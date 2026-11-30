import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from '@/domain/artifacts/types'
import { checkGateways } from '@/domain/validation/regions'

const start: WorkflowNode = { id: 'start', type: 'START' }
const end: WorkflowNode = { id: 'end', type: 'END' }
const task = (id: string): WorkflowNode => ({ id, type: 'TASK', task_template_id: 't' })
const batchSplit = (id = 'split', extra: object = {}): WorkflowNode => ({
  id,
  type: 'GATEWAY',
  gateway_type: 'BATCH_SPLIT',
  ...extra,
})
const batchJoin = (id = 'join', split = 'split', extra: object = {}): WorkflowNode => ({
  id,
  type: 'GATEWAY',
  gateway_type: 'BATCH_JOIN',
  batch_join: { gateway_node_id: split },
  ...extra,
})
const parSplit = (id = 'psplit'): WorkflowNode => ({ id, type: 'GATEWAY', gateway_type: 'PARALLEL_SPLIT' })
const parJoin = (id = 'pjoin', split = 'psplit', extra: object = {}): WorkflowNode => ({
  id,
  type: 'GATEWAY',
  gateway_type: 'PARALLEL_JOIN',
  parallel_join: { gateway_node_id: split, ...extra },
})
const edge = (source: string, target: string, id = `${source}>${target}`): WorkflowEdge => ({
  id,
  source_id: source,
  target_id: target,
})

/** The codes `checkGateways` reports for a workflow, each with the node or edge it is on. */
function codes(nodes: WorkflowNode[], edges: WorkflowEdge[]): string[] {
  const out: string[] = []
  const def: WorkflowDefinition = { id: 'w', nodes, edges }
  checkGateways(def, (code, _message, place) => out.push(`${code}@${place.nodeId ?? place.edgeId}`))
  return out
}

const goodBatch = (): [WorkflowNode[], WorkflowEdge[]] => [
  [start, batchSplit(), task('a'), batchJoin(), end],
  [edge('start', 'split'), edge('split', 'a'), edge('a', 'join'), edge('join', 'end')],
]

describe('checkGateways: BATCH', () => {
  it('accepts a split, a task and a join', () => {
    expect(codes(...goodBatch())).toEqual([])
  })

  it('accepts a nested split whose join stays inside the outer region', () => {
    const nodes = [
      start,
      batchSplit('outer'),
      batchSplit('inner'),
      task('a'),
      batchJoin('inner_join', 'inner'),
      batchJoin('outer_join', 'outer'),
      end,
    ]
    const edges = [
      edge('start', 'outer'),
      edge('outer', 'inner'),
      edge('inner', 'a'),
      edge('a', 'inner_join'),
      edge('inner_join', 'outer_join'),
      edge('outer_join', 'end'),
    ]
    expect(codes(nodes, edges)).toEqual([])
  })

  it('reports a join with no gateway_node_id, a join of a missing split, and a split with no join', () => {
    expect(codes([start, batchSplit(), { ...batchJoin(), batch_join: {} }, end], [edge('start', 'split')])).toEqual([
      'join_gateway_missing@join',
      'split_join_missing@split',
    ])
    expect(codes([start, batchJoin('join', 'nope'), end], [edge('start', 'join'), edge('join', 'end')])).toEqual([
      'join_split_missing@join',
    ])
  })

  it('reports two joins naming one split', () => {
    const [nodes, edges] = goodBatch()
    expect(codes([...nodes, batchJoin('join2')], edges)).toContain('split_joins_multiple@join2')
  })

  it('reports a path to END, a dead end and a node that cannot reach the join', () => {
    const [nodes, edges] = goodBatch()
    expect(codes(nodes, [...edges, edge('a', 'end')])).toEqual(['region_end@end'])
    expect(codes([...nodes, task('dead')], [...edges, edge('split', 'dead')])).toEqual(['region_dead_end@dead'])
    expect(codes([...nodes, task('loop')], [...edges, edge('split', 'loop'), edge('loop', 'loop')])).toEqual([
      'region_no_join@loop',
    ])
  })

  it('reports an edge entering the region from outside, and one entering the join from outside', () => {
    const [nodes, edges] = goodBatch()
    expect(codes([...nodes, task('x')], [...edges, edge('start', 'x'), edge('x', 'a')])).toEqual(['region_entry@x>a'])
    expect(codes([...nodes, task('x')], [...edges, edge('start', 'x'), edge('x', 'join')])).toEqual([
      'join_entry@x>join',
    ])
  })

  it('reports a nested split whose join is outside the region', () => {
    const nodes = [
      start,
      batchSplit('outer'),
      batchSplit('inner'),
      batchJoin('outer_join', 'outer'),
      batchJoin('inner_join', 'inner'),
      end,
    ]
    const edges = [
      edge('start', 'outer'),
      edge('outer', 'inner'),
      edge('inner', 'outer_join'),
      edge('outer_join', 'inner_join'),
      edge('inner_join', 'end'),
    ]
    expect(codes(nodes, edges)).toContain('region_nested_join@inner')
  })

  it('reports a split with no out-edge once, in workflowRules, and checks no region for it', () => {
    expect(codes([start, batchSplit(), batchJoin(), end], [edge('start', 'split'), edge('join', 'end')])).toEqual([])
  })

  it('ignores a path to a node that does not exist', () => {
    const [nodes, edges] = goodBatch()
    expect(codes(nodes, [...edges, edge('a', 'ghost')])).toEqual([])
  })

  it('reports mappings on the join and malformed mappings on the split', () => {
    const [nodes, edges] = goodBatch()
    const withJoinMapping = nodes.map((n) => (n.id === 'join' ? { ...n, input_mapping: { a: 'b' } } : n))
    expect(codes(withJoinMapping, edges)).toEqual(['batch_join_mappings@join'])
    const bad = (extra: object) => nodes.map((n) => (n.id === 'split' ? { ...n, ...extra } : n))
    expect(codes(bad({ input_mapping: { x: '_secret' } }), edges)).toEqual(['batch_split_mapping@split'])
    expect(codes(bad({ input_mapping: { _items: 'y' } }), edges)).toEqual(['batch_split_mapping@split'])
    expect(codes(bad({ output_mapping: { x: 'out', y: 'out' } }), edges)).toEqual(['batch_split_mapping@split'])
    expect(codes(bad({ output_mapping: { 'x?': 'out' } }), edges)).toEqual([])
    expect(codes(bad({ batch_gateway: { items_variable: 'lots' }, input_mapping: { lots: 'y' } }), edges)).toEqual([
      'batch_split_mapping@split',
    ])
  })

  it('warns of a split whose branches all go to its join, and not of one with work between', () => {
    const nodes = [start, batchSplit(), batchJoin(), end]
    const edges = [
      edge('start', 'split'),
      edge('split', 'join', 'e1'),
      edge('split', 'join', 'e2'),
      edge('join', 'end'),
    ]
    expect(codes(nodes, edges)).toEqual(['empty_batch_split@split'])
    expect(codes(...goodBatch())).toEqual([])
    const mixed = [...edges.slice(0, 2), edge('split', 'a'), edge('a', 'join'), edge('join', 'end')]
    expect(codes([...nodes, task('a')], mixed)).toEqual([])
  })
})

describe('checkGateways: PARALLEL', () => {
  const nodes = [start, parSplit(), task('a'), task('b'), parJoin(), end]
  const edges = [
    edge('start', 'psplit'),
    edge('psplit', 'a'),
    edge('psplit', 'b'),
    edge('a', 'pjoin'),
    edge('b', 'pjoin'),
    edge('pjoin', 'end'),
  ]

  it('accepts a split with two branches and a join', () => {
    expect(codes(nodes, edges)).toEqual([])
  })

  it('reports a merge_by_id key with a dot or with no id field', () => {
    const merged = (merge: object) =>
      nodes.map((n) => (n.id === 'pjoin' ? parJoin('pjoin', 'psplit', { merge_by_id: merge }) : n))
    expect(codes(merged({ 'a.b': 'id' }), edges)).toEqual(['merge_by_id_invalid@pjoin'])
    expect(codes(merged({ items: '' }), edges)).toEqual(['merge_by_id_invalid@pjoin'])
    expect(codes(merged({ items: 'id' }), edges)).toEqual([])
  })

  it('reports a branch that reaches END and a branch that dead-ends', () => {
    expect(codes(nodes, [...edges, edge('a', 'end')])).toEqual(['region_end@end'])
    expect(codes([...nodes, task('c')], [...edges, edge('psplit', 'c')])).toEqual(['region_dead_end@c'])
  })
})
