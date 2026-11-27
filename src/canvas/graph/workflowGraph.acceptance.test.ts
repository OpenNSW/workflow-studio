// Fixture: test/fixtures/acceptance/workspace-tnsw-macros (see SOURCES.md there) for the real PARALLEL_SPLIT; the other
// cases are synthetic definitions built in the test.
import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildWorkflowGraph, compareGoStrings } from '@/canvas/graph/workflowGraph'
import { loadFixture, workflowDefinition } from '@/test/acceptance/canvasApp'

const ASTRAL = '\u{1F600}' // UTF-8 F0 9F 98 80; UTF-16 D83D DE00
const REPLACEMENT = '�' // UTF-8 EF BF BD

function splitFlow(gatewayType: string, outIds: string[]): WorkflowDefinition {
  return {
    id: 'synthetic_split',
    nodes: [
      { id: 'start', type: 'START' },
      { id: 'g', type: 'GATEWAY', gateway_type: gatewayType },
      ...outIds.map((_, i) => ({ id: `t${i}`, type: 'TASK', task_template_id: 'x' })),
    ],
    edges: [
      { id: 'in', source_id: 'start', target_id: 'g' },
      ...outIds.map((id, i) => ({ id, source_id: 'g', target_id: `t${i}`, condition: `c == ${i}` })),
    ],
  }
}

describe('AT-D2: merge order for PARALLEL_SPLIT, evaluation order for exclusive and batch splits', () => {
  it('AT-D2: compareGoStrings orders by code point (Go sort.Strings), not by UTF-16 code unit', () => {
    expect(compareGoStrings('a', 'b')).toBeLessThan(0)
    expect(compareGoStrings('b', 'a')).toBeGreaterThan(0)
    expect(compareGoStrings('a', 'a')).toBe(0)
    // JS `<` puts the astral character first (0xD83D < 0xFFFD); Go's byte order puts U+FFFD first.
    expect(ASTRAL < REPLACEMENT).toBe(true)
    expect(compareGoStrings(REPLACEMENT, ASTRAL)).toBeLessThan(0)
    expect(compareGoStrings(ASTRAL, REPLACEMENT)).toBeGreaterThan(0)
  })

  it('AT-D2: PARALLEL_SPLIT out-edges get no order and a merge order by edge id in Go order', () => {
    const graph = buildWorkflowGraph(splitFlow('PARALLEL_SPLIT', [ASTRAL, 'a', REPLACEMENT]))
    const out = graph.edges.filter((e) => e.edge.source_id === 'g')
    expect(out.map((e) => e.id)).toEqual([ASTRAL, 'a', REPLACEMENT])
    expect(out.map((e) => e.order)).toEqual([null, null, null])
    expect(out.map((e) => e.mergeOrder)).toEqual([
      { position: 3, of: 3 },
      { position: 1, of: 3 },
      { position: 2, of: 3 },
    ])
    expect(out.map((e) => e.outPosition)).toEqual([
      { position: 1, of: 3 },
      { position: 2, of: 3 },
      { position: 3, of: 3 },
    ])
    expect(graph.edges.find((e) => e.id === 'in')!.mergeOrder).toBeNull()
    expect(graph.edges.find((e) => e.id === 'in')!.order).toBeNull()
  })

  for (const gatewayType of ['EXCLUSIVE_SPLIT', 'BATCH_SPLIT']) {
    it(`AT-D2: ${gatewayType} out-edges are numbered in edges order and get no merge order`, () => {
      const graph = buildWorkflowGraph(splitFlow(gatewayType, ['z', 'a', 'm']))
      const out = graph.edges.filter((e) => e.edge.source_id === 'g')
      expect(out.map((e) => e.order)).toEqual([1, 2, 3])
      expect(out.map((e) => e.mergeOrder)).toEqual([null, null, null])
    })
  }

  it('AT-D2: sltb customs_post_cdn_fork (PARALLEL_SPLIT): no order on any out-edge, merge orders 1..n by id', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-macros')
    const definition = workflowDefinition(workspace, 'tnsw', 'sltb-blendsheet-approval')
    const graph = buildWorkflowGraph(definition)
    const out = graph.edges.filter((e) => e.edge.source_id === 'customs_post_cdn_fork')
    expect(out.length).toBeGreaterThan(1)
    expect(out.every((e) => e.order === null)).toBe(true)
    const sorted = [...out].sort((a, b) => compareGoStrings(a.id, b.id))
    expect(sorted.map((e) => e.mergeOrder)).toEqual(sorted.map((_, i) => ({ position: i + 1, of: out.length })))
  })
})
