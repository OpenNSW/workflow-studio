// Acceptance tests for #5 (edit workflows): the editor hook's seam for #6 and its conflict check, through Testing
// Library's renderHook. The workspace is the real domain's over a memory store wrapped to record every applyChange.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), edited in memory for one case.
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import { applyPrepared, mergeWritten, prepareChain } from '@/domain/change'
import { loadEditorMeta, type LoadedEditorMeta } from '@/domain/editorMeta'
import { createMemoryStore, etagOf } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import { findArtifact, openWorkspace, type Workspace } from '@/domain/workspace'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import { spyStore } from '@/test/acceptance/spyStore'
import type { EditorState } from '@/domain/workflowEdit/state'
import { moveNode, setNodeText, setWorkflowName } from '@/domain/workflowEdit/ops'
import { CONFLICT_MESSAGE, workflowSaveSteps } from '@/domain/workflowEdit/saveSteps'
import { gateSave } from '@/domain/saveCheck'
import { useWorkflowEditor } from '@/canvas/useWorkflowEditor'
import { EditorSessionsContext, type EditorSession, type EditorSessions } from '@/app/editorSessions'
import { UnsavedGuardProvider } from '@/app/unsavedGuard'

const REVIEW_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'
const REVIEW_LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/review_workflow.layout'
const REF: ArtifactRef = {
  bundle: 'npqs',
  kind: 'workflow',
  id: 'npqs-visual-sample-draw--review-workflow',
  version: '',
}
const STEP = 'npqs-visual-sample-draw--officer-review'

/** A map-backed EditorSessions: the context's contract, held by App in the studio. */
function mapSessions(): EditorSessions {
  const map = new Map<string, EditorSession>()
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach((l) => l())
  return {
    get: (path) => map.get(path),
    set: (path, s) => {
      map.set(path, s)
      notify()
    },
    drop: (path) => {
      map.delete(path)
      notify()
    },
    subscribe: (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
}

interface Props {
  workspace: Workspace
  artifact: Artifact
}

async function setup(edit?: (files: Record<string, string>) => void) {
  const files = fixtureFiles('workspace-npqs')
  edit?.(files)
  const inner = createMemoryStore(files)
  const { store, calls } = spyStore(inner)
  const workspace = await openWorkspace(store)
  const artifact = findArtifact(workspace, REF)!
  const loaded: LoadedEditorMeta = await loadEditorMeta(store, artifact)
  const sessions = mapSessions()
  const onSelectionChange = vi.fn()
  const onWorkspaceChange = vi.fn()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <UnsavedGuardProvider>
      <EditorSessionsContext.Provider value={sessions}>{children}</EditorSessionsContext.Provider>
    </UnsavedGuardProvider>
  )
  const hook = renderHook(
    (props: Props) =>
      useWorkflowEditor({
        workspace: props.workspace,
        store,
        artifact: props.artifact,
        loaded,
        selection: null,
        onSelectionChange,
        onWorkspaceChange,
      }),
    { wrapper, initialProps: { workspace, artifact } },
  )
  return { inner, store, calls, workspace, artifact, loaded, hook, onWorkspaceChange }
}

const partsShape = (parts: Awaited<ReturnType<typeof prepareChain>>) =>
  parts.map((p) => ({ kind: p.kind, writes: p.writes }))

describe('AT-D10: the seam #6 calls', () => {
  it('AT-D10: saveStepsWith gives the same parts as workflowSaveSteps on the session state with the template set', async () => {
    const { store, calls, workspace, artifact, loaded, hook } = await setup()
    const initial: EditorState = hook.result.current.state
    expect(hook.result.current.dirty).toBe(false)

    act(() => {
      expect(hook.result.current.apply((s) => setWorkflowName(s, 'Edited review'))).toBeNull()
    })
    const at = initial.positions.get('start')!
    act(() => {
      expect(hook.result.current.apply((s) => moveNode(s, 0, { x: at.x + 10, y: at.y }))).toBeNull()
    })
    expect(hook.result.current.dirty).toBe(true)

    const present = hook.result.current.state
    const apiCall = present.definition.nodes.findIndex((n) => n.id === 'api_call')
    const withTemplate = setNodeText(present, apiCall, 'task_template_id', STEP)
    if (!withTemplate.ok) throw new Error('setNodeText refused')
    const expected = await prepareChain(
      workspace,
      workflowSaveSteps({
        ref: REF,
        present: withTemplate.state,
        saved: initial,
        meta: loaded.meta,
        layoutSource: loaded.source,
        layoutReadError: null,
        baseEtag: artifact.source!.etag,
      }),
    )
    const parts = await prepareChain(workspace, hook.result.current.seam.saveStepsWith('api_call', STEP))
    expect(partsShape(parts)).toEqual(partsShape(expected))
    expect(parts.flatMap((p) => p.writes.map((w) => w.path)).sort()).toEqual([REVIEW_LAYOUT, REVIEW_WF].sort())
    // Not recorded yet.
    expect(hook.result.current.state).toBe(present)
    expect(calls).toHaveLength(0)

    gateSave(parts, { pins: new Map() })
    const applied = await applyPrepared(store, parts, 'Create step and use it')
    act(() => {
      hook.result.current.seam.commitSaved(applied, 'api_call', STEP)
    })
    expect(hook.result.current.dirty).toBe(false)
    expect(hook.result.current.state.definition.nodes[apiCall].task_template_id).toBe(STEP)
    expect(hook.result.current.canUndo).toBe(true)

    // The base etag follows the commit: the next save against the merged workspace is not a conflict.
    const merged = mergeWritten(workspace, parts, applied)
    hook.rerender({ workspace: merged, artifact: findArtifact(merged, REF)! })
    act(() => {
      hook.result.current.apply((s) => setWorkflowName(s, 'Edited again'))
    })
    await act(() => hook.result.current.save())
    expect(hook.result.current.saveError).toBeNull()
    expect(calls).toHaveLength(2)
    const wfWrite = calls[1].writes.find((w) => w.path === REVIEW_WF)!
    expect(wfWrite.ifMatch).toBe(await etagOf(calls[0].writes.find((w) => w.path === REVIEW_WF)!.text))
    expect((JSON.parse(wfWrite.text) as { name: string }).name).toBe('Edited again')
  })

  it('AT-D10: saveStepsWith refuses an id used by more than one node with invalid_value', async () => {
    const { hook, calls } = await setup((files) => {
      const wf = JSON.parse(files[REVIEW_WF]) as { nodes: { id: string }[] }
      wf.nodes[2].id = 'userform'
      files[REVIEW_WF] = JSON.stringify(wf, null, 2) + '\n'
    })
    let thrown: unknown
    try {
      hook.result.current.seam.saveStepsWith('userform', STEP)
    } catch (e) {
      thrown = e
    }
    expect(thrown).toBeInstanceOf(StudioError)
    expect((thrown as StudioError).code).toBe('invalid_value')
    expect((thrown as StudioError).message).toBe('Node id "userform" is used by more than one node; rename one first')
    expect(calls).toHaveLength(0)
  })
})

describe('AT-D11 (hook): a dirty session whose base is stale refuses to save', () => {
  it('AT-D11: the workspace’s etag changes behind a dirty session; save shows the conflict and the store isn’t called', async () => {
    const { inner, store, calls, hook } = await setup()
    act(() => {
      hook.result.current.apply((s) => setWorkflowName(s, 'Edited review'))
    })
    expect(hook.result.current.dirty).toBe(true)

    const outside = JSON.parse(inner.files()[REVIEW_WF]) as { name: string }
    outside.name = 'Changed elsewhere'
    inner.setFile(REVIEW_WF, JSON.stringify(outside, null, 2) + '\n')
    const fresh = await openWorkspace(store)
    hook.rerender({ workspace: fresh, artifact: findArtifact(fresh, REF)! })
    // The dirty session is kept, with its edits.
    expect(hook.result.current.state.definition.name).toBe('Edited review')

    await act(() => hook.result.current.save())
    await waitFor(() => expect(hook.result.current.saveError).not.toBeNull())
    expect(hook.result.current.saveError!.message).toBe(CONFLICT_MESSAGE(REVIEW_WF))
    expect(calls).toHaveLength(0)
    expect(hook.result.current.dirty).toBe(true)
    expect((JSON.parse(inner.files()[REVIEW_WF]) as { name: string }).name).toBe('Changed elsewhere')
  })
})
