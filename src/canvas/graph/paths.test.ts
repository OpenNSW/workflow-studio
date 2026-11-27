import { describe, expect, it } from 'vitest'
import { pathThrough } from '@/canvas/graph/paths'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'

/** start → a → b → end, a → c → end, and b → a looping back. */
const graph = buildWorkflowGraph({
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'a', type: 'TASK' },
    { id: 'b', type: 'TASK' },
    { id: 'c', type: 'TASK' },
    { id: 'end', type: 'END' },
    { id: 'lone', type: 'TASK' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'a' },
    { id: 'e1', source_id: 'a', target_id: 'b' },
    { id: 'e2', source_id: 'b', target_id: 'end' },
    { id: 'e3', source_id: 'a', target_id: 'c' },
    { id: 'e4', source_id: 'c', target_id: 'end' },
    { id: 'e5', source_id: 'b', target_id: 'a' },
  ],
})
const node = (index: number) => ({ element: 'node' as const, index, id: graph.nodeAt(index)?.id ?? '' })
const sorted = (s: ReadonlySet<number>): number[] => [...s].sort((x, y) => x - y)

describe('pathThrough', () => {
  it('is null for no selection and for an entry that is not drawn', () => {
    expect(pathThrough(graph, null)).toBeNull()
    expect(pathThrough(graph, { element: 'node', index: 99, id: 'x' })).toBeNull()
    expect(pathThrough(graph, { element: 'edge', index: 99, id: 'x' })).toBeNull()
  })

  it('lights upstream and downstream of a node, leaving out the loop edge', () => {
    const path = pathThrough(graph, node(2))!
    expect(sorted(path.nodes)).toEqual([0, 1, 2, 4])
    expect(sorted(path.edges)).toEqual([0, 1, 2])
  })

  it('lights only the node for one with no edges', () => {
    const path = pathThrough(graph, node(5))!
    expect(sorted(path.nodes)).toEqual([5])
    expect(path.edges.size).toBe(0)
  })

  it('lights an edge with the paths that lead to and from it', () => {
    const path = pathThrough(graph, { element: 'edge', index: 3, id: 'e3' })!
    expect(sorted(path.nodes)).toEqual([0, 1, 3, 4])
    expect(sorted(path.edges)).toEqual([0, 3, 4])
  })

  it('walks a graph with no START from its first node', () => {
    const cycle = buildWorkflowGraph({
      id: 'c',
      nodes: [
        { id: 'x', type: 'TASK' },
        { id: 'y', type: 'TASK' },
      ],
      edges: [
        { id: 'xy', source_id: 'x', target_id: 'y' },
        { id: 'yx', source_id: 'y', target_id: 'x' },
      ],
    })
    expect(sorted(pathThrough(cycle, { element: 'node', index: 0, id: 'x' })!.edges)).toEqual([0])
  })
})
