import { describe, expect, it, vi } from 'vitest'
import * as dagre from '@dagrejs/dagre'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { fillPositions } from '@/domain/workflowEdit/state'
import { layoutWorkflow, nodeSize, type NodeBox } from '@/canvas/graph/layout'
import { centresOf, freeSpot, MIN_GAP, snapAway } from '@/canvas/graph/placement'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'

vi.mock('@dagrejs/dagre', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dagrejs/dagre')>()
  return { ...actual, layout: vi.fn(actual.layout) }
})

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'a', type: 'TASK' },
    { id: 'b', type: 'TASK' },
    { id: 'end', type: 'END' },
    { id: 'end', type: 'END' },
    { id: '', type: 'TASK' },
  ],
  edges: [
    { id: 'e1', source_id: 'start', target_id: 'a' },
    { id: 'e2', source_id: 'a', target_id: 'b' },
    { id: 'e3', source_id: 'b', target_id: 'end' },
  ],
}

function apart(a: { x: number; y: number; width: number; height: number }, b: NodeBox): boolean {
  return (
    a.x + a.width / 2 + MIN_GAP <= b.x - b.width / 2 ||
    b.x + b.width / 2 + MIN_GAP <= a.x - a.width / 2 ||
    a.y + a.height / 2 + MIN_GAP <= b.y - b.height / 2 ||
    b.y + b.height / 2 + MIN_GAP <= a.y - a.height / 2
  )
}

describe('centresOf', () => {
  it('takes the first box of an id and skips nodes with no id', () => {
    const layout = layoutWorkflow(buildWorkflowGraph(definition))
    const centres = centresOf(layout)
    expect([...centres.keys()].sort()).toEqual(['a', 'b', 'end', 'start'])
  })
})

describe('layoutWorkflow with every centre stored', () => {
  it('does not run dagre and draws the same boxes and routes', () => {
    const graph = buildWorkflowGraph({ ...definition, nodes: definition.nodes.slice(0, 4) })
    const auto = layoutWorkflow(graph)
    expect(vi.mocked(dagre.layout)).toHaveBeenCalled()
    vi.mocked(dagre.layout).mockClear()
    const stored = layoutWorkflow(graph, fillPositions(new Map(), centresOf(auto)))
    expect(vi.mocked(dagre.layout)).not.toHaveBeenCalled()
    expect(stored.boxes.map((b) => [b.x, b.y])).toEqual(auto.boxes.map((b) => [b.x, b.y]))
    expect([...stored.routes]).toEqual([...auto.routes])
  })
})

describe('freeSpot', () => {
  const layout = layoutWorkflow(buildWorkflowGraph(definition))

  it('keeps the spacing from every box, near a node or not', () => {
    for (const near of [null, ...layout.boxes]) {
      const at = freeSpot(layout, 'TASK', near)
      for (const b of layout.boxes) expect(apart({ ...at, ...nodeSize('TASK') }, b)).toBe(true)
    }
  })

  it('starts at (100, 100) in a workflow with no boxes', () => {
    const empty = layoutWorkflow(buildWorkflowGraph({ id: 'e', nodes: [], edges: [] }))
    expect(freeSpot(empty, 'START', null)).toEqual({ x: 100, y: 100 })
  })
})

describe('snapAway', () => {
  const layout = layoutWorkflow(buildWorkflowGraph(definition))
  const a = layout.boxes.find((b) => b.id === 'a')!

  it('keeps a centre that is clear', () => {
    expect(snapAway(layout, 'TASK', a.index, { x: a.x + 0.4, y: a.y })).toEqual({ x: Math.round(a.x + 0.4), y: a.y })
  })

  it('moves a node dropped on another to the nearest clear place', () => {
    const b = layout.boxes.find((x) => x.id === 'b')!
    const at = snapAway(layout, 'TASK', a.index, { x: b.x + 5, y: b.y })
    for (const other of layout.boxes.filter((x) => x.index !== a.index)) {
      expect(apart({ ...at, ...nodeSize('TASK') }, other)).toBe(true)
    }
  })

  it('does not count the node being moved as a neighbour', () => {
    expect(snapAway(layout, 'TASK', a.index, { x: a.x, y: a.y })).toEqual({ x: a.x, y: a.y })
  })
})
