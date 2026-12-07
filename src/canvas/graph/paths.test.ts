import { describe, expect, it } from 'vitest'
import { FOCUS_STEPS, neighbourhood, pathThrough } from '@/canvas/graph/paths'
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

describe('neighbourhood', () => {
  /** A chain n0 → n1 → … → n6. */
  const chain = buildWorkflowGraph({
    id: 'chain',
    nodes: Array.from({ length: 7 }, (_, i) => ({ id: `n${i}`, type: i === 0 ? 'START' : i === 6 ? 'END' : 'TASK' })),
    edges: Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, source_id: `n${i}`, target_id: `n${i + 1}` })),
  })
  const at = (index: number) => ({ element: 'node' as const, index, id: `n${index}` })

  it('is null for no selection and for an entry that is not drawn', () => {
    expect(neighbourhood(chain, null)).toBeNull()
    expect(neighbourhood(chain, { element: 'node', index: 99, id: 'x' })).toBeNull()
    expect(neighbourhood(chain, { element: 'edge', index: 99, id: 'x' })).toBeNull()
  })

  it('keeps two steps up and down a node by default', () => {
    expect(FOCUS_STEPS).toBe(2)
    const near = neighbourhood(chain, at(3))!
    expect(sorted(near.nodes)).toEqual([1, 2, 3, 4, 5])
    expect(sorted(near.edges)).toEqual([1, 2, 3, 4])
  })

  it('stops at the ends of the graph and takes another step count', () => {
    expect(sorted(neighbourhood(chain, at(0))!.nodes)).toEqual([0, 1, 2])
    expect(sorted(neighbourhood(chain, at(3), 1)!.nodes)).toEqual([2, 3, 4])
    expect(sorted(neighbourhood(chain, at(3), 0)!.nodes)).toEqual([3])
  })

  it('counts a selected edge as the first step each way', () => {
    const near = neighbourhood(chain, { element: 'edge', index: 3, id: 'c3' })!
    expect(sorted(near.nodes)).toEqual([2, 3, 4, 5])
    expect(sorted(near.edges)).toEqual([2, 3, 4])
  })

  it('follows a loop back, which the full path highlight leaves out', () => {
    const near = neighbourhood(graph, node(2))!
    expect(near.edges.has(5)).toBe(true)
    expect(near.nodes.has(1)).toBe(true)
  })
})
