import { describe, expect, it } from 'vitest'
import { prepareChain } from '@/domain/change'
import { loadEditorMeta } from '@/domain/editorMeta'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { moveNode, setWorkflowName } from '@/domain/workflowEdit/ops'
import { workflowSaveSteps } from '@/domain/workflowEdit/saveSteps'
import type { EditorState } from '@/domain/workflowEdit/state'

const REF = { bundle: 'b', kind: 'workflow', id: 'w', version: '' }
const WF = { id: 'w', nodes: [{ id: 'start', type: 'START' }], edges: [] }

async function setup(layout?: string) {
  const files: Record<string, string> = {
    'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] }),
    'b/w.json': JSON.stringify(WF, null, 2) + '\n',
  }
  if (layout !== undefined) files['b/.layout/w.layout'] = layout
  const store = createMemoryStore(files)
  const ws = await openWorkspace(store)
  const artifact = findArtifact(ws, REF)!
  const loaded = await loadEditorMeta(store, artifact)
  const saved: EditorState = {
    definition: artifact.model?.kind === 'workflow' ? artifact.model.value : WF,
    positions: new Map([['start', { x: 0, y: 0 }]]),
  }
  const input = (present: EditorState, overwriteInvalidLayout?: boolean) => ({
    ref: REF,
    present,
    saved,
    meta: loaded.meta,
    layoutSource: loaded.source,
    layoutReadError: null,
    baseEtag: artifact.source!.etag,
    overwriteInvalidLayout,
  })
  return { ws, saved, input }
}

describe('workflowSaveSteps with a layout file that is not a layout', () => {
  it('refuses to replace it, and replaces it when told to', async () => {
    const { ws, saved, input } = await setup('{"schema": "other"}')
    const moved = moveNode(saved, 0, { x: 5, y: 5 })
    if (!moved.ok) throw new Error('refused')
    await expect(prepareChain(ws, workflowSaveSteps(input(moved.state)))).rejects.toMatchObject({
      code: 'invalid_layout',
    })
    const parts = await prepareChain(ws, workflowSaveSteps(input(moved.state, true)))
    expect(parts.at(-1)?.writes).toHaveLength(1)
  })
})

describe('workflowSaveSteps', () => {
  it('builds only the workflow step for a property edit, and the layout step too for a move', async () => {
    const { saved, input } = await setup()
    const renamed = setWorkflowName(saved, 'N')
    const moved = moveNode(saved, 0, { x: 1, y: 1 })
    if (!renamed.ok || !moved.ok) throw new Error('refused')
    expect(workflowSaveSteps(input(renamed.state))).toHaveLength(1)
    expect(workflowSaveSteps(input(moved.state))).toHaveLength(2)
  })
})
