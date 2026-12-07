import { describe, expect, it, vi } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { activateNode } from '@/canvas/activateNode'

async function setup() {
  const store = createMemoryStore({
    'b/manifest.json': JSON.stringify({
      artifacts: [
        { id: 'w', kind: 'workflow', version: '', path: 'w.json' },
        { id: 'tt', kind: 'task_template', version: '', path: 'tt.json' },
        { id: 'sub', kind: 'workflow', version: '', path: 'sub.json' },
      ],
    }),
    'b/w.json': JSON.stringify({
      id: 'w',
      nodes: [
        { id: 'start', type: 'START' },
        { id: 'run', type: 'TASK', task_template_id: 'tt' },
        { id: 'fan', type: 'SPLIT_TASK', task_template_id: 'sub', split_task: { mode: 'SAME_TEMPLATE' } },
      ],
      edges: [{ id: 'e', source_id: 'start', target_id: 'run' }],
    }),
    'b/tt.json': JSON.stringify({ id: 'tt' }),
    'b/sub.json': JSON.stringify({ id: 'sub', nodes: [], edges: [] }),
  })
  const ws = await openWorkspace(store)
  const artifact = findArtifact(ws, { bundle: 'b', kind: 'workflow', id: 'w' })
  if (!artifact) throw new Error('missing workflow')
  return { ws, artifact, index: buildReferenceIndex(ws) }
}

describe('activateNode', () => {
  it('opens the task of a TASK node, with the node as the origin', async () => {
    const { ws, artifact, index } = await setup()
    const onOpen = vi.fn()
    activateNode(ws, index, artifact, { element: 'node', index: 1, id: 'run' }, onOpen)
    expect(onOpen).toHaveBeenCalledWith(
      { screen: 'task', bundle: 'b', templateId: 'tt', kinds: ['task_template'] },
      { workflow: artifact.ref, nodeId: 'run' },
    )
  })

  it('opens the workflow of a SPLIT_TASK node', async () => {
    const { ws, artifact, index } = await setup()
    const onOpen = vi.fn()
    activateNode(ws, index, artifact, { element: 'node', index: 2, id: 'fan' }, onOpen)
    expect(onOpen).toHaveBeenCalledWith(
      { screen: 'workflow', ref: expect.objectContaining({ id: 'sub' }) as unknown },
      { workflow: artifact.ref, nodeId: 'fan' },
    )
  })

  it('does nothing for a node that leads nowhere, an edge, or a node that is not there', async () => {
    const { ws, artifact, index } = await setup()
    const onOpen = vi.fn()
    activateNode(ws, index, artifact, { element: 'node', index: 0, id: 'start' }, onOpen)
    activateNode(ws, index, artifact, { element: 'edge', index: 0, id: 'e' }, onOpen)
    activateNode(ws, index, artifact, { element: 'node', index: 9, id: 'gone' }, onOpen)
    expect(onOpen).not.toHaveBeenCalled()
  })
})
