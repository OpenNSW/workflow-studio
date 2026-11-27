import { describe, expect, it } from 'vitest'
import { findNodes } from '@/canvas/graph/findNode'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'

const graph = buildWorkflowGraph({
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'n1_review_docs', type: 'TASK', task_template_id: 'tt-review' },
    { id: 'review', type: 'TASK' },
    { id: 'end', type: 'END' },
  ],
  edges: [],
})
const titles = new Map([
  [0, 'Start'],
  [1, 'Check documents'],
  [2, 'Review'],
  [3, 'End'],
])

describe('findNodes', () => {
  it('returns nothing for an empty query or one with only separators', () => {
    expect(findNodes(graph, titles, '')).toEqual([])
    expect(findNodes(graph, titles, ' _-. ')).toEqual([])
  })

  it('matches words in the title, id or template id, in file order', () => {
    expect(findNodes(graph, titles, 'revi').map((f) => f.id)).toEqual(['n1_review_docs', 'review'])
    expect(findNodes(graph, titles, 'tt review').map((f) => f.id)).toEqual(['n1_review_docs'])
    expect(findNodes(graph, titles, 'check docs').map((f) => f.id)).toEqual(['n1_review_docs'])
  })

  it('puts an exact id or title match first', () => {
    expect(findNodes(graph, titles, ' REVIEW ').map((f) => f.id)).toEqual(['review', 'n1_review_docs'])
  })

  it('falls back to the node label when a title is missing', () => {
    expect(findNodes(graph, new Map(), 'end')[0]).toMatchObject({ id: 'end', title: 'end' })
  })

  it('limits the results and reports the region of a hidden node', () => {
    expect(findNodes(graph, titles, 'e', undefined, 1)).toHaveLength(1)
    expect(findNodes(graph, titles, 'e', undefined, -3)).toEqual([])
    expect(findNodes(graph, titles, 'docs', new Map([[1, 7]]))[0].inRegion).toBe(7)
  })
})
