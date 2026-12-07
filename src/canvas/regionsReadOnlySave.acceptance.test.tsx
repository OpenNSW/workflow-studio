// Carried from 21a's debt review 2: when a save is refused because the layout file's `regions` isn't a list, the editor
// shows why and doesn't offer to replace the layout file, since replacing it can't make the names savable. The editor
// hook is driven through renderHook over the real domain on a memory store. Its `loaded` input is a layout read with
// one region name, marked read-only, which is the state a save of names against a non-list `regions` meets.
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { createEditorSessions, EditorSessionsContext } from '@/app/editorSessions'
import { UnsavedGuardProvider } from '@/app/unsavedGuard'
import { loadEditorMeta, type LoadedEditorMeta } from '@/domain/editorMeta'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { moveNode } from '@/domain/workflowEdit/ops'
import { useWorkflowEditor } from '@/canvas/useWorkflowEditor'
import { spyStore } from '@/test/acceptance/spyStore'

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
const LAYOUT = `${JSON.stringify({ schema: 'workflow-studio/layout@1', nodes: [], regions: [{ split: 'start', name: 'Named' }] }, null, 2)}\n`

describe('Carried: a read-only regions refusal offers no layout replacement', () => {
  it('Carried: the save error says why and offers neither "Replace layout" nor a conflict way out; nothing is written', async () => {
    const files = {
      'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] }),
      'b/w.json': `${JSON.stringify(WF, null, 2)}\n`,
      'b/.layout/w.layout': LAYOUT,
    }
    const { store, calls } = spyStore(createMemoryStore(files))
    const workspace = await openWorkspace(store)
    const artifact = findArtifact(workspace, REF)!
    const read = await loadEditorMeta(store, artifact)
    if ('readFailed' in read) throw new Error('layout not read')
    expect(read.meta.regions?.get('start')?.name).toBe('Named')
    const loaded: LoadedEditorMeta = { ...read, meta: { ...read.meta, regionsReadOnly: true } }
    const wrapper = ({ children }: { children: ReactNode }) => (
      <UnsavedGuardProvider>
        <EditorSessionsContext.Provider value={createEditorSessions()}>{children}</EditorSessionsContext.Provider>
      </UnsavedGuardProvider>
    )
    const hook = renderHook(
      () =>
        useWorkflowEditor({
          workspace,
          store,
          artifact,
          loaded,
          selection: null,
          onSelectionChange: vi.fn(),
          onWorkspaceChange: vi.fn(),
        }),
      { wrapper },
    )
    act(() => {
      hook.result.current.apply((s) => moveNode(s, 0, { x: 1, y: 1 }))
    })
    await act(() => hook.result.current.save())
    expect(hook.result.current.saveError).toEqual({
      message:
        'Couldn’t save: The layout file’s regions isn’t a list, so region names can’t be saved; the names would be lost',
      replaceLayout: false,
      conflict: false,
    })
    expect(calls).toHaveLength(0)
  })
})
