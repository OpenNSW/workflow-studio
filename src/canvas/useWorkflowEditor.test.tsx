import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createEditorSessions, EditorSessionsContext } from '@/app/editorSessions'
import { UnsavedGuardProvider } from '@/app/unsavedGuard'
import { loadEditorMeta } from '@/domain/editorMeta'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { addNode, deleteNode, moveNode, setWorkflowName } from '@/domain/workflowEdit/ops'
import { useWorkflowEditor } from '@/canvas/useWorkflowEditor'

const REF = { bundle: 'b', kind: 'workflow', id: 'w', version: '' }
const WF = {
  id: 'w',
  name: 'Flow',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'end', type: 'END' },
  ],
  edges: [{ id: 'e1', source_id: 'start', target_id: 'end' }],
}

function files(workflow: unknown = WF, extra: Record<string, string> = {}): Record<string, string> {
  return {
    'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] }),
    'b/w.json': JSON.stringify(workflow, null, 2) + '\n',
    ...extra,
  }
}

async function setup(initial = files(), loadedOverride?: { readFailed: string }) {
  const store = createMemoryStore(initial)
  const workspace = await openWorkspace(store)
  const artifact = findArtifact(workspace, REF)!
  const loaded = loadedOverride ?? (await loadEditorMeta(store, artifact))
  const sessions = createEditorSessions()
  const onSelectionChange = vi.fn()
  const onWorkspaceChange = vi.fn()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <UnsavedGuardProvider>
      <EditorSessionsContext.Provider value={sessions}>{children}</EditorSessionsContext.Provider>
    </UnsavedGuardProvider>
  )
  const hook = renderHook(
    () =>
      useWorkflowEditor({ workspace, store, artifact, loaded, selection: null, onSelectionChange, onWorkspaceChange }),
    { wrapper },
  )
  return { store, sessions, hook, onSelectionChange, onWorkspaceChange, workspace, artifact }
}

describe('useWorkflowEditor', () => {
  it('returns a refusal, and records nothing, for an edit that is refused', async () => {
    const { hook } = await setup()
    let refusal = null as ReturnType<typeof hook.result.current.apply>
    act(() => {
      refusal = hook.result.current.apply((s) => deleteNode(s, 99))
    })
    expect(refusal).toMatchObject({ code: 'no_such_element' })
    expect(hook.result.current.canUndo).toBe(false)
    expect(hook.result.current.dirty).toBe(false)
  })

  it('reports the selection each edit, undo and redo restores', async () => {
    const { hook, onSelectionChange } = await setup()
    act(() => {
      hook.result.current.apply((s) => addNode(s, { type: 'TASK' }, { x: 0, y: 0 }))
    })
    expect(onSelectionChange).toHaveBeenLastCalledWith({ element: 'node', index: 2, id: 'task_1' })
    act(() => hook.result.current.undo())
    expect(onSelectionChange).toHaveBeenLastCalledWith(null)
    expect(hook.result.current.canRedo).toBe(true)
    act(() => hook.result.current.redo())
    expect(hook.result.current.state.definition.nodes).toHaveLength(3)
  })

  it('fills every drawn node’s position when it opens, so a first edit moves nothing else', async () => {
    const { hook } = await setup()
    expect([...hook.result.current.state.positions.keys()].sort()).toEqual(['end', 'start'])
  })

  it('shows a node being dragged where the pointer has it, one frame later, and drops the override at the end', async () => {
    const { hook } = await setup()
    const at = hook.result.current.state.positions.get('start')!
    act(() => hook.result.current.drag(0, { x: at.x + 50, y: at.y }))
    await waitFor(() => expect(hook.result.current.positionsForView.get('start')?.x).toBe(at.x + 50))
    expect(hook.result.current.state.positions.get('start')?.x).toBe(at.x)
    act(() => hook.result.current.drag(0, null))
    expect(hook.result.current.positionsForView.get('start')?.x).toBe(at.x)
  })

  it('saves nothing, and calls no store, when nothing changed', async () => {
    const { hook, store } = await setup()
    const apply = vi.spyOn(store, 'applyChange')
    await act(() => hook.result.current.save())
    expect(apply).not.toHaveBeenCalled()
  })

  it('writes the edit, merges it into the workspace and reports Saved', async () => {
    const { hook, store, onWorkspaceChange } = await setup()
    act(() => {
      hook.result.current.apply((s) => setWorkflowName(s, 'Renamed'))
    })
    await act(() => hook.result.current.save())
    expect((JSON.parse(store.files()['b/w.json']) as { name: string }).name).toBe('Renamed')
    expect(onWorkspaceChange).toHaveBeenCalledTimes(1)
    expect(hook.result.current.dirty).toBe(false)
    expect(hook.result.current.justSaved).toBe(true)
    act(() => {
      hook.result.current.apply((s) => setWorkflowName(s, 'Again'))
    })
    expect(hook.result.current.justSaved).toBe(false)
  })

  it('shows the blocking problems, and writes nothing, when the save check fails', async () => {
    const { hook, store } = await setup()
    act(() => {
      hook.result.current.apply((s) => deleteNode(s, 0))
    })
    await act(() => hook.result.current.save())
    expect(hook.result.current.problems.map((p) => p.code)).toContain('no_start')
    expect(hook.result.current.saveError).toBeNull()
    expect(store.changes()).toHaveLength(0)
  })

  it('refuses a move when the layout file could not be read, and says why', async () => {
    const { hook, store } = await setup(files(), { readFailed: 'permission denied' })
    act(() => {
      hook.result.current.apply((s) => moveNode(s, 0, { x: 1, y: 1 }))
    })
    await act(() => hook.result.current.save())
    expect(hook.result.current.saveError?.message).toMatch(/layout file couldn't be read \(permission denied\)/)
    expect(store.changes()).toHaveLength(0)
  })

  it('offers to replace a layout file that is not a layout', async () => {
    const { hook, store } = await setup(files(WF, { 'b/.layout/w.layout': '{"schema": "other"}' }))
    act(() => {
      hook.result.current.apply((s) => moveNode(s, 0, { x: 1, y: 1 }))
    })
    await act(() => hook.result.current.save())
    expect(hook.result.current.saveError).toMatchObject({ replaceLayout: true, conflict: false })
    await act(() => hook.result.current.save({ overwriteInvalidLayout: true }))
    expect(hook.result.current.saveError).toBeNull()
    expect(store.files()['b/.layout/w.layout']).toContain('workflow-studio/layout@1')
  })

  it('discards the edits and starts again from what is on disk', async () => {
    const { hook, store, onWorkspaceChange } = await setup()
    act(() => {
      hook.result.current.apply((s) => setWorkflowName(s, 'Mine'))
    })
    store.setFile('b/w.json', JSON.stringify({ ...WF, name: 'Theirs' }, null, 2) + '\n')
    await act(() => hook.result.current.discardAndReload())
    expect(hook.result.current.state.definition.name).toBe('Theirs')
    expect(hook.result.current.dirty).toBe(false)
    expect(onWorkspaceChange).toHaveBeenCalledTimes(1)
  })

  it('keeps the edits and says so when the reload fails', async () => {
    const { hook, store } = await setup()
    act(() => {
      hook.result.current.apply((s) => setWorkflowName(s, 'Mine'))
    })
    store.setFile('b/w.json', '{')
    await act(() => hook.result.current.discardAndReload())
    expect(hook.result.current.reloadError).toMatch(/Couldn’t reload/)
    expect(hook.result.current.state.definition.name).toBe('Mine')
  })

  it('starts again from the file when a clean session was begun from another version of it', async () => {
    const { sessions, workspace, artifact } = await setup()
    const old = sessions.get(artifact.path)!
    sessions.set(artifact.path, { ...old, baseEtag: '"old"' })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <UnsavedGuardProvider>
        <EditorSessionsContext.Provider value={sessions}>{children}</EditorSessionsContext.Provider>
      </UnsavedGuardProvider>
    )
    const again = renderHook(
      () =>
        useWorkflowEditor({
          workspace,
          store: createMemoryStore(files()),
          artifact,
          loaded: { readFailed: 'x' },
          selection: null,
          onSelectionChange: vi.fn(),
          onWorkspaceChange: vi.fn(),
        }),
      { wrapper },
    )
    expect(sessions.get(artifact.path)?.baseEtag).toBe(artifact.source?.etag)
    expect(again.result.current.dirty).toBe(false)
  })
})
