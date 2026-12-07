import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { snapAway, freeSpot } from '@/canvas/graph/placement'
import { reconcileSelection, reconcileShown, selectionOfKey } from '@/canvas/graph/selection'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'a', type: 'START' },
    { id: 'b', type: 'TASK', task_template_id: 't' },
    { id: 'c', type: 'END' },
  ],
  edges: [
    { id: 'e0', source_id: 'a', target_id: 'b' },
    { id: 'toGhost', source_id: 'b', target_id: 'finish' },
    { id: 'fromGhost', source_id: 'nowhere', target_id: 'c' },
    { id: 'both', source_id: 'x', target_id: 'y' },
  ],
}
const graph = buildWorkflowGraph(definition)
const placed = new Map([
  ['a', { x: 0, y: 0 }],
  ['b', { x: 300, y: 0 }],
  ['c', { x: 600, y: 0 }],
])

describe('dangling edges in the graph', () => {
  it('lists an edge with exactly one missing end, with its anchor and the id it names', () => {
    expect(graph.danglingEdges.map((d) => [d.id, d.anchor, d.anchorEnd, d.missingId])).toEqual([
      ['toGhost', 1, 'source', 'finish'],
      ['fromGhost', 2, 'target', 'nowhere'],
    ])
    expect(graph.danglingAt(1)?.id).toBe('toGhost')
    expect(graph.danglingAt(3)).toBeUndefined()
    expect(graph.cantDraw.filter((c) => c.element === 'edge').map((c) => c.id)).toEqual([
      'toGhost',
      'fromGhost',
      'both',
    ])
    expect(graph.edgeAt(1)).toBeUndefined()
  })
})

describe('selecting a dangling edge', () => {
  it('is kept by reconcileShown, not by reconcileSelection, and only while its id holds', () => {
    const s = { element: 'edge', index: 1, id: 'toGhost' } as const
    expect(reconcileShown(graph, s)).toEqual(s)
    expect(reconcileSelection(graph, s)).toBeNull()
    expect(reconcileShown(graph, { ...s, id: 'other' })).toBeNull()
    expect(reconcileShown(graph, { element: 'edge', index: 3, id: 'both' })).toBeNull()
    expect(reconcileShown(graph, { element: 'node', index: 1, id: 'b' })).toEqual({
      element: 'node',
      index: 1,
      id: 'b',
    })
    expect(reconcileShown(graph, null)).toBeNull()
  })
})

describe('a stand-in is no node', () => {
  it('names no selection, so a drag or a connection from it changes nothing', () => {
    expect(selectionOfKey(graph, 'g1')).toBeNull()
    expect(selectionOfKey(graph, 'e1')).toEqual({ element: 'edge', index: 1, id: 'toGhost' })
  })
})

describe('the layout of dangling edges', () => {
  const layout = layoutWorkflow(graph, placed)

  it('puts a stand-in beside each anchor, to the right of a source and to the left of a target', () => {
    expect(layout.ghosts.map((g) => g.missingId)).toEqual(['finish', 'nowhere'])
    const [right, left] = layout.ghosts
    expect(right.x).toBeGreaterThan(300 + 120)
    expect(left.x).toBeLessThan(600 - 120)
  })

  it('keeps the stand-ins out of the nodes but routes the dangling edges and counts them in the bounds', () => {
    expect(layout.boxes).toHaveLength(3)
    expect(layout.routes.has(1)).toBe(true)
    expect(layout.routes.has(2)).toBe(true)
    expect(layout.routes.has(3)).toBe(false)
    for (const g of layout.ghosts) {
      expect(layout.bounds.minX).toBeLessThanOrEqual(g.x - g.width / 2)
      expect(layout.bounds.maxX).toBeGreaterThanOrEqual(g.x + g.width / 2)
    }
  })

  it('moves a stand-in that would overlap a node or another stand-in', () => {
    const crowded = buildWorkflowGraph({
      id: 'w',
      nodes: [{ id: 'a', type: 'TASK' }],
      edges: [
        { id: 'e1', source_id: 'a', target_id: 'm1' },
        { id: 'e2', source_id: 'a', target_id: 'm2' },
      ],
    })
    const l = layoutWorkflow(crowded, new Map([['a', { x: 0, y: 0 }]]))
    expect(l.ghosts).toHaveLength(2)
    expect(l.ghosts[0].y).not.toBe(l.ghosts[1].y)
  })

  it('draws no stand-in for an anchor a collapsed region hides', () => {
    const l = layoutWorkflow(graph, placed, {
      regions: [{ split: 1, join: 1, members: [1], parent: null } as never],
      collapsed: new Set([1]),
    })
    expect(l.ghosts.map((g) => g.missingId)).toEqual(['nowhere'])
  })

  it('treats a stand-in as occupied when placing a new node', () => {
    const [ghost] = layout.ghosts
    const spot = snapAway(layout, 'TASK', null, { x: ghost.x, y: ghost.y })
    expect(Math.abs(spot.x - ghost.x) >= 1 || Math.abs(spot.y - ghost.y) >= 1).toBe(true)
    const near = freeSpot(layout, 'TASK', layout.boxes[1])
    expect(Math.abs(near.x - ghost.x) * 2 >= 240 + 160 || Math.abs(near.y - ghost.y) * 2 >= 72 + 40).toBe(true)
  })
})
