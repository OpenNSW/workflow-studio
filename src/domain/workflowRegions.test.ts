import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from '@/domain/artifacts/types'
import { builtInRegionName, findRegions, regionName } from '@/domain/workflowRegions'

const node = (id: string, type: string, extra: Partial<WorkflowNode> = {}): WorkflowNode => ({ id, type, ...extra })
const edge = (id: string, source_id: string, target_id: string): WorkflowEdge => ({ id, source_id, target_id })

/** start → fan (BATCH_SPLIT) → work → fan_join (BATCH_JOIN) → end */
const batch: WorkflowDefinition = {
  id: 'b',
  nodes: [
    node('start', 'START'),
    node('fan_split', 'GATEWAY', { gateway_type: 'BATCH_SPLIT', name: 'Per item' }),
    node('work', 'TASK', { task_template_id: 't' }),
    node('fan_join', 'GATEWAY', { gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 'fan_split' } }),
    node('end', 'END'),
  ],
  edges: [
    edge('e1', 'start', 'fan_split'),
    edge('e2', 'fan_split', 'work'),
    edge('e3', 'work', 'fan_join'),
    edge('e4', 'fan_join', 'end'),
  ],
}

describe('findRegions', () => {
  it('finds a BATCH pair with its members and counts', () => {
    expect(findRegions(batch)).toEqual([
      { kind: 'BATCH', split: 1, join: 3, members: [1, 2, 3], parent: null, tasks: 1, gateways: 2 },
    ])
  })

  it('finds nothing in a workflow with no gateways, and in an empty one', () => {
    expect(findRegions({ id: 'x', nodes: [], edges: [] })).toEqual([])
    expect(findRegions({ id: 'x', nodes: [node('a', 'START')], edges: [] })).toEqual([])
  })

  it('leaves out a pair whose join names no split, or whose join is never reached', () => {
    const dangling: WorkflowDefinition = {
      ...batch,
      nodes: batch.nodes.map((n) => (n.id === 'fan_join' ? { ...n, batch_join: { gateway_node_id: 'nope' } } : n)),
    }
    expect(findRegions(dangling)).toEqual([])
    const unreached: WorkflowDefinition = { ...batch, edges: batch.edges.filter((e) => e.id !== 'e3') }
    expect(findRegions(unreached)).toEqual([])
  })

  it('ignores edges to unknown nodes and uses the first node of a repeated id', () => {
    const odd: WorkflowDefinition = {
      ...batch,
      nodes: [...batch.nodes, node('work', 'TASK')],
      edges: [...batch.edges, edge('e5', 'work', 'ghost')],
    }
    expect(findRegions(odd).map((r) => r.members)).toEqual([[1, 2, 3]])
  })

  it('nests a region and reports its parent', () => {
    const nested: WorkflowDefinition = {
      id: 'n',
      nodes: [
        node('start', 'START'),
        node('outer', 'GATEWAY', { gateway_type: 'BATCH_SPLIT' }),
        node('inner', 'GATEWAY', { gateway_type: 'BATCH_SPLIT' }),
        node('t', 'TASK'),
        node('inner_join', 'GATEWAY', { gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 'inner' } }),
        node('outer_join', 'GATEWAY', { gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 'outer' } }),
        node('end', 'END'),
      ],
      edges: [
        edge('1', 'start', 'outer'),
        edge('2', 'outer', 'inner'),
        edge('3', 'inner', 't'),
        edge('4', 't', 'inner_join'),
        edge('5', 'inner_join', 'outer_join'),
        edge('6', 'outer_join', 'end'),
      ],
    }
    const regions = findRegions(nested)
    expect(regions.map((r) => [r.split, r.parent])).toEqual([
      [1, null],
      [2, 1],
    ])
  })

  it('is not closed when a member reaches an END before the join', () => {
    const early: WorkflowDefinition = {
      ...batch,
      edges: [...batch.edges, edge('e5', 'work', 'end')],
    }
    expect(findRegions(early)).toEqual([])
  })
})

describe('regionName', () => {
  const region = findRegions(batch)[0]

  it('prefers a stored name, then the split name, then the id without its split word', () => {
    expect(regionName(region, batch, new Map([['fan_split', 'Fan out']]))).toBe('Fan out')
    expect(regionName(region, batch, new Map([['fan_split', '  ']]))).toBe('Per item')
    expect(regionName(region, batch)).toBe('Per item')
    const unnamed: WorkflowDefinition = {
      ...batch,
      nodes: batch.nodes.map((n) => (n.id === 'fan_split' ? node('fan_split', 'GATEWAY') : n)),
    }
    expect(builtInRegionName(1, unnamed)).toBe('Fan')
    expect(builtInRegionName(99, unnamed)).toBe('(no id)')
  })

  it('keeps an id that is only a split word', () => {
    const only: WorkflowDefinition = { ...batch, nodes: [node('split', 'GATEWAY')], edges: [] }
    expect(builtInRegionName(0, only)).toBe('Split')
  })
})
