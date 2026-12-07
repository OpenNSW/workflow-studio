import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createEditorSessions, EditorSessionsContext } from '@/app/editorSessions'
import { UnsavedGuardProvider } from '@/app/unsavedGuard'
import { loadEditorMeta } from '@/domain/editorMeta'
import { StudioError } from '@/domain/storage'
import { createMemoryStore, etagOf } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { applyPrepared, prepareChain } from '@/domain/change'
import { gateSave } from '@/domain/saveCheck'
import { addNode, deleteNode, moveNode, renameNode, setWorkflowName } from '@/domain/workflowEdit/ops'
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

describe('useWorkflowEditor: undo across a save and edits during one', () => {
  it('is dirty again after undoing past a save, and the second save writes the reverted workflow and layout with the new etags', async () => {
    const { hook, store } = await setup()
    act(() => {
      hook.result.current.apply((s) => moveNode(s, 0, { x: 7, y: 7 }))
    })
    await act(() => hook.result.current.save())
    const first = store.changes()[0]
    expect(first.writes.map((w) => w.path)).toEqual(['b/.layout/w.layout'])
    expect(hook.result.current.dirty).toBe(false)

    act(() => hook.result.current.undo())
    expect(hook.result.current.dirty).toBe(true)
    await act(() => hook.result.current.save())
    const second = store.changes()[1]
    const layoutWrite = second.writes.find((w) => w.path === 'b/.layout/w.layout')!
    expect(layoutWrite.ifMatch).toBe(await etagOf(first.writes[0].text))
    expect(layoutWrite.text).not.toBe(first.writes[0].text)
    expect(hook.result.current.dirty).toBe(false)
  })

  function holdSave(setupResult: Awaited<ReturnType<typeof setup>>, fail = false) {
    const { hook, store } = setupResult
    act(() => {
      hook.result.current.apply((s) => setWorkflowName(s, 'First'))
    })
    const real = store.applyChange.bind(store)
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const counter = { applies: 0 }
    store.applyChange = async (change) => {
      counter.applies += 1
      await gate
      if (fail) throw new StudioError('io', 'disk full')
      return real(change)
    }
    let saving: Promise<void> = Promise.resolve()
    act(() => {
      saving = hook.result.current.save()
    })
    return { release, saving: () => saving, counter }
  }

  it('ignores an edit, undo, redo, drag and second save while a save is in flight, and is clean after it', async () => {
    const run = await setup()
    const { hook, store } = run
    const held = holdSave(run)
    expect(hook.result.current.saving).toBe(true)
    let refusal = null as ReturnType<typeof hook.result.current.apply>
    act(() => {
      refusal = hook.result.current.apply((s) => setWorkflowName(s, 'Second'))
      hook.result.current.undo()
      hook.result.current.redo()
      hook.result.current.drag(0, { x: 1, y: 1 })
    })
    await act(() => hook.result.current.save())
    expect(held.counter.applies).toBe(1)
    expect(refusal).toMatchObject({ code: 'locked' })
    expect(hook.result.current.state.definition.name).toBe('First')
    expect(hook.result.current.positionsForView).toBe(hook.result.current.state.positions)
    held.release()
    await act(() => held.saving())
    expect(hook.result.current.saving).toBe(false)
    expect(hook.result.current.dirty).toBe(false)
    expect((JSON.parse(store.files()['b/w.json']) as { name: string }).name).toBe('First')
    expect(hook.result.current.apply((s) => setWorkflowName(s, 'Third'))).toBeNull()
  })

  it('draws the saved position, not a drag still under the pointer, once a save starts', async () => {
    const { hook } = await setup()
    const at = hook.result.current.state.positions.get('start')!
    act(() => {
      hook.result.current.apply((s) => setWorkflowName(s, 'Renamed'))
    })
    act(() => hook.result.current.drag(0, { x: at.x + 80, y: at.y }))
    await waitFor(() => expect(hook.result.current.positionsForView.get('start')?.x).toBe(at.x + 80))
    await act(() => hook.result.current.save())
    expect(hook.result.current.positionsForView.get('start')?.x).toBe(at.x)
  })

  it('is editable again and still unsaved after a save that fails', async () => {
    const run = await setup()
    const { hook } = run
    const held = holdSave(run, true)
    held.release()
    await act(() => held.saving())
    expect(hook.result.current.saveError?.message).toMatch(/disk full/)
    expect(hook.result.current.saving).toBe(false)
    expect(hook.result.current.dirty).toBe(true)
    let refusal = null as ReturnType<typeof hook.result.current.apply>
    act(() => {
      refusal = hook.result.current.apply((s) => setWorkflowName(s, 'Again'))
    })
    expect(refusal).toBeNull()
  })

  it('is read-only while a flow holds the seam’s lock, until it lets go, once', async () => {
    const { hook } = await setup()
    let release: () => void = () => {}
    act(() => {
      release = hook.result.current.seam.lock()
    })
    expect(hook.result.current.saving).toBe(true)
    expect(hook.result.current.apply((s) => setWorkflowName(s, 'x'))).toMatchObject({ code: 'locked' })
    await act(() => hook.result.current.save())
    act(() => {
      release()
      release()
    })
    expect(hook.result.current.saving).toBe(false)
    expect(hook.result.current.apply((s) => setWorkflowName(s, 'x'))).toBeNull()
  })

  it('ends a session with nothing unsaved when the view goes, and keeps one with edits', async () => {
    const clean = await setup()
    const path = clean.artifact.path
    clean.hook.unmount()
    expect(clean.sessions.get(path)).toBeUndefined()
    const dirty = await setup()
    act(() => {
      dirty.hook.result.current.apply((s) => setWorkflowName(s, 'Mine'))
    })
    dirty.hook.unmount()
    expect(dirty.sessions.get(dirty.artifact.path)).toBeDefined()
  })
})

describe('useWorkflowEditor: the seam when the editor changes between the two calls', () => {
  const STEP = 'tpl'
  const withTask = {
    ...WF,
    nodes: [...WF.nodes, { id: 'job', type: 'TASK' }],
  }

  it('takes what the steps were built from as saved, so an edit in between stays unsaved', async () => {
    const { hook, store, workspace } = await setup(files(withTask))
    const steps = hook.result.current.seam.saveStepsWith('job', STEP)
    act(() => {
      hook.result.current.apply((s) => setWorkflowName(s, 'Between'))
    })
    const parts = await prepareChain(workspace, steps)
    gateSave(parts, { pins: new Map() })
    const applied = await applyPrepared(store, parts, 'Create step and use it')
    act(() => hook.result.current.seam.commitSaved(applied, 'job', STEP))
    expect(hook.result.current.dirty).toBe(true)
    expect(hook.result.current.state.definition.nodes[2].task_template_id).toBe(STEP)

    expect((JSON.parse(store.files()['b/w.json']) as { name: string }).name).toBe('Flow')
  })

  it('is clean when nothing changed in between, and refuses a commit that no steps were built for', async () => {
    const { hook, store, workspace } = await setup(files(withTask))
    const steps = hook.result.current.seam.saveStepsWith('job', STEP)
    const parts = await prepareChain(workspace, steps)
    const applied = await applyPrepared(store, parts, 'Create step and use it')
    act(() => hook.result.current.seam.commitSaved(applied, 'job', STEP))
    expect(hook.result.current.dirty).toBe(false)
    expect(() => hook.result.current.seam.commitSaved(applied, 'job', STEP)).toThrow(/without saveStepsWith/)
  })

  it('leaves the template edit unrecorded, and the editor unsaved, when the node was renamed in between', async () => {
    const { hook, store, workspace } = await setup(files(withTask))
    const steps = hook.result.current.seam.saveStepsWith('job', STEP)
    act(() => {
      hook.result.current.apply((s) => renameNode(s, 2, 'renamed'))
    })
    const parts = await prepareChain(workspace, steps)
    const applied = await applyPrepared(store, parts, 'Create step and use it')
    act(() => hook.result.current.seam.commitSaved(applied, 'job', STEP))
    expect(hook.result.current.dirty).toBe(true)
  })
})
