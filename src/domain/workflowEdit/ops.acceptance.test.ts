// @vitest-environment node
// Acceptance tests for #5 (edit workflows), unit layer: the React-free edit operations over loaded workflow values.
// Fixtures: test/fixtures/acceptance/workspace-tnsw-macros, workspace-npqs and workspace-npqs-apply (see SOURCES.md in
// each), opened over a memory store.
import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition, WorkflowNode } from '@/domain/artifacts/types'
import type { NodePosition } from '@/domain/editorMeta'
import { jsonEqual, type JsonValue } from '@/domain/json/parse'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import type { EditorState } from '@/domain/workflowEdit/state'
import {
  addNode,
  connect,
  deleteEdge,
  deleteNode,
  moveNode,
  moveOutEdge,
  renameEdge,
  renameNode,
  type EditOutcome,
} from '@/domain/workflowEdit/ops'
import { checkEdgeId, checkNodeId, nextEdgeId, nextNodeId } from '@/domain/workflowEdit/ids'

async function definitionOf(fixture: string, bundle: string, id: string): Promise<WorkflowDefinition> {
  const ws = await openWorkspace(createMemoryStore(fixtureFiles(fixture)))
  const a = findArtifact(ws, { bundle, kind: 'workflow', id })
  expect(a, `workflow ${id}`).toBeDefined()
  expect(a!.loadError).toBeNull()
  if (a!.model?.kind !== 'workflow') throw new Error(`${id} is not a loaded workflow`)
  return a!.model.value
}

function ok(outcome: EditOutcome): Extract<EditOutcome, { ok: true }> {
  if (!outcome.ok) throw new Error(`refused: ${outcome.refusal.code}: ${outcome.refusal.message}`)
  return outcome
}

function refused(outcome: EditOutcome): Extract<EditOutcome, { ok: false }>['refusal'] {
  expect(outcome.ok, 'the edit is refused').toBe(false)
  if (outcome.ok) throw new Error('expected a refusal')
  return outcome.refusal
}

const indexOfNode = (d: WorkflowDefinition, id: string): number => {
  const i = d.nodes.findIndex((n) => n.id === id)
  expect(i, `node ${id}`).toBeGreaterThanOrEqual(0)
  return i
}
const indexOfEdge = (d: WorkflowDefinition, id: string): number => {
  const i = d.edges.findIndex((e) => e.id === id)
  expect(i, `edge ${id}`).toBeGreaterThanOrEqual(0)
  return i
}

/** JSON text with member order kept: equal texts mean equal values and the same member order everywhere. */
const ordered = (v: unknown): string => JSON.stringify(v)

/** A deep snapshot, to show a value wasn't mutated. */
const snapshot = <T>(v: T): T => structuredClone(v)

describe('AT-1: edit operations keep what they don’t touch', () => {
  it('AT-1: add a TASK, connect it from trade_3_prepare_split_items, delete it: the value is as loaded', async () => {
    const original = await definitionOf('workspace-tnsw-macros', 'tnsw', 'trade-export')
    const before = snapshot(original)
    const start: EditorState = { definition: original, positions: new Map() }

    const added = ok(addNode(start, { type: 'TASK' }, { x: 900, y: 400 }))
    const newId = added.state.definition.nodes[added.state.definition.nodes.length - 1].id
    expect(added.state.definition.nodes).toHaveLength(original.nodes.length + 1)
    expect(added.selection).toEqual({ element: 'node', index: original.nodes.length, id: newId })

    const source = indexOfNode(added.state.definition, 'trade_3_prepare_split_items')
    const connected = ok(connect(added.state, source, newId))
    const newEdge = connected.state.definition.edges[connected.state.definition.edges.length - 1]
    expect(newEdge.source_id).toBe('trade_3_prepare_split_items')
    expect(newEdge.target_id).toBe(newId)

    const removed = ok(deleteNode(connected.state, indexOfNode(connected.state.definition, newId)))
    const result = removed.state.definition

    expect(jsonEqual(result as unknown as JsonValue, original as unknown as JsonValue)).toBe(true)
    expect(ordered(result)).toBe(ordered(original))
    expect(result.nodes.filter((n) => 'lane' in n)).toHaveLength(4)
    expect(result.nodes.find((n) => n.id === 'end')?.end).toEqual({ outcome: 'success' })
    // Untouched nodes and edges are the loaded objects, and the loaded value was not mutated.
    result.nodes.forEach((n, i) => expect(n).toBe(original.nodes[i]))
    result.edges.forEach((e, i) => expect(e).toBe(original.edges[i]))
    expect(ordered(original)).toBe(ordered(before))
    expect(removed.state.positions.has(newId)).toBe(false)
  })
})

describe('AT-2: renaming a node cascades within the workflow', () => {
  it('AT-2: review_application → review updates e1, e2 and the layout; renames to "end" and "" are refused', async () => {
    const def = await definitionOf('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
    const positions = new Map<string, NodePosition>([
      ['start', { x: 100, y: 100 }],
      ['review_application', { x: 300, y: 100 }],
      ['end', { x: 500, y: 100 }],
    ])
    const s: EditorState = { definition: def, positions }

    const renamed = ok(renameNode(s, 1, 'review'))
    const d = renamed.state.definition
    expect(d.nodes.map((n) => n.id)).toEqual(['start', 'review', 'end'])
    expect(d.edges[0].id).toBe('e1')
    expect(d.edges[0].target_id).toBe('review')
    expect(d.edges[1].id).toBe('e2')
    expect(d.edges[1].source_id).toBe('review')
    expect(renamed.state.positions.get('review')).toEqual({ x: 300, y: 100 })
    expect(renamed.state.positions.has('review_application')).toBe(false)
    expect(renamed.selection).toEqual({ element: 'node', index: 1, id: 'review' })
    // Everything else on the node is kept, in order.
    expect(ordered({ ...d.nodes[1], id: 'review_application' })).toBe(ordered(def.nodes[1]))

    const after = snapshot({ d: renamed.state.definition, p: [...renamed.state.positions] })
    const duplicate = refused(renameNode(renamed.state, 1, 'end'))
    expect(duplicate.code).toBe('duplicate_id')
    expect(duplicate.field).toBe('id')
    expect(duplicate.message).toMatch(/\bend\b/)
    const empty = refused(renameNode(renamed.state, 1, ''))
    expect(empty.code).toBe('empty_id')
    expect(empty.field).toBe('id')
    expect(empty.message.trim()).not.toBe('')
    expect({ d: renamed.state.definition, p: [...renamed.state.positions] }).toEqual(after)
  })
})

describe('AT-3: deleting a node deletes its edges', () => {
  it('AT-3: deleting officer_review removes it and e2, e3; the rest keep their order', async () => {
    const def = await definitionOf('workspace-npqs-apply', 'tnsw', 'npqs-apply-phyto-cert')
    const out = ok(deleteNode({ definition: def, positions: new Map() }, indexOfNode(def, 'officer_review')))
    expect(out.state.definition.nodes.map((n) => n.id)).toEqual([
      'start',
      'applicant_submission',
      'review_gateway',
      'end',
    ])
    expect(out.state.definition.edges.map((e) => e.id)).toEqual(['e1', 'e_approve', 'e_needs_info'])
    expect(out.selection).toBeNull()
  })
})

describe('AT-4: reordering a split’s out-edges reorders `edges`', () => {
  it('AT-4: e_needs_info moved before e_approve; members unchanged; other edges keep their slots', async () => {
    const def = await definitionOf('workspace-npqs-apply', 'tnsw', 'npqs-apply-phyto-cert')
    const out = ok(moveOutEdge({ definition: def, positions: new Map() }, indexOfEdge(def, 'e_needs_info'), -1))
    const edges = out.state.definition.edges
    expect(edges.map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e_needs_info', 'e_approve'])
    for (const e of edges) expect(e).toBe(def.edges.find((x) => x.id === e.id))
    expect(out.selection).toEqual({ element: 'edge', index: 3, id: 'e_needs_info' })
    // Moving it back restores the file order.
    const back = ok(moveOutEdge(out.state, 3, 1))
    expect(back.state.definition.edges.map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e_approve', 'e_needs_info'])
  })
})

describe('AT-D6: reorder is offered on split gateways only', () => {
  it('AT-D6: moving e2 (out of TASK applicant_submission) is refused with not_a_split', async () => {
    const def = await definitionOf('workspace-npqs-apply', 'tnsw', 'npqs-apply-phyto-cert')
    const refusal = refused(moveOutEdge({ definition: def, positions: new Map() }, indexOfEdge(def, 'e2'), 1))
    expect(refusal.code).toBe('not_a_split')
    expect(refusal.field).toBe('order')
  })
})

describe('AT-N4: node types the MVP doesn’t edit are kept exactly', () => {
  it('AT-N4: renaming the PARALLEL_SPLIT updates its join and edges; moving the SPLIT_TASK touches positions only', async () => {
    const def = await definitionOf('workspace-tnsw-macros', 'tnsw', 'sltb-blendsheet-approval')
    const before = snapshot(def)
    const positions = new Map<string, NodePosition>(
      def.nodes.map((n, i): [string, NodePosition] => [n.id, { x: 100 + 240 * i, y: 100 }]),
    )
    const fork = indexOfNode(def, 'customs_post_cdn_fork')
    const cdn = indexOfNode(def, 'customs_4_create_cdn')
    const renamed = ok(renameNode({ definition: def, positions }, fork, 'post_cdn_fork'))
    const moved = ok(moveNode(renamed.state, cdn, { x: 1234.4, y: 567.6 }))
    const d = moved.state.definition

    const join = d.nodes.find((n) => n.id === 'customs_post_cdn_join') as WorkflowNode & {
      parallel_join: { gateway_node_id: string }
    }
    expect(join.parallel_join.gateway_node_id).toBe('post_cdn_fork')

    const namedOld = (e: { source_id: string; target_id: string }) =>
      e.source_id === 'customs_post_cdn_fork' || e.target_id === 'customs_post_cdn_fork'
    const touched = def.edges.map((e, i) => (namedOld(e) ? i : -1)).filter((i) => i >= 0)
    expect(touched.length).toBeGreaterThan(0)
    expect(d.edges.filter(namedOld)).toHaveLength(0)
    for (const i of touched) {
      const was = def.edges[i]
      const now = d.edges[i]
      expect(now.id).toBe(was.id)
      expect(now.source_id).toBe(was.source_id === 'customs_post_cdn_fork' ? 'post_cdn_fork' : was.source_id)
      expect(now.target_id).toBe(was.target_id === 'customs_post_cdn_fork' ? 'post_cdn_fork' : was.target_id)
      expect(Object.keys(now)).toEqual(Object.keys(was))
    }

    const cdnNode = d.nodes[cdn]
    expect(cdnNode).toBe(def.nodes[cdn])
    expect(cdnNode.split_task).toEqual(before.nodes[cdn].split_task)
    const emit = indexOfNode(def, 'customs_1_emit_cusdec')
    expect(d.nodes[emit].signaling).toEqual(before.nodes[emit].signaling)
    expect(moved.state.positions.get('customs_4_create_cdn')).toEqual({ x: 1234, y: 568 })
    expect(moved.state.positions.get('post_cdn_fork')).toEqual(positions.get('customs_post_cdn_fork'))
    expect(moved.state.positions.has('customs_post_cdn_fork')).toBe(false)

    const joinIndex = indexOfNode(def, 'customs_post_cdn_join')
    d.nodes.forEach((n, i) => {
      if (i === fork) {
        expect(ordered({ ...n, id: 'customs_post_cdn_fork' })).toBe(ordered(before.nodes[i]))
      } else if (i === joinIndex) {
        const expected = structuredClone(before.nodes[i]) as WorkflowNode & {
          parallel_join: { gateway_node_id: string }
        }
        expected.parallel_join.gateway_node_id = 'post_cdn_fork'
        expect(ordered(n)).toBe(ordered(expected))
      } else {
        expect(jsonEqual(n as JsonValue, before.nodes[i] as JsonValue), `node ${n.id}`).toBe(true)
      }
    })
    d.edges.forEach((e, i) => {
      if (!touched.includes(i))
        expect(jsonEqual(e as JsonValue, before.edges[i] as JsonValue), `edge ${e.id}`).toBe(true)
    })
    expect(d.id).toBe(before.id)
    expect(d.name).toBe(before.name)
    expect(ordered(def)).toBe(ordered(before))
  })
})

describe('AT-N2 (unit): no duplicate or empty ids', () => {
  it('AT-N2 (unit): officer_review → end, e3 → e1 and e3 → "" are refused; the state is unchanged', async () => {
    const def = await definitionOf('workspace-npqs-apply', 'tnsw', 'npqs-apply-phyto-cert')
    const before = snapshot(def)
    const s: EditorState = { definition: def, positions: new Map() }
    expect(refused(renameNode(s, indexOfNode(def, 'officer_review'), 'end')).code).toBe('duplicate_id')
    const e3 = indexOfEdge(def, 'e3')
    const dup = refused(renameEdge(s, e3, 'e1'))
    expect(dup.code).toBe('duplicate_id')
    expect(dup.field).toBe('id')
    expect(dup.message).toMatch(/\be1\b/)
    const empty = refused(renameEdge(s, e3, ''))
    expect(empty.code).toBe('empty_id')
    expect(empty.field).toBe('id')
    expect(ordered(def)).toBe(ordered(before))

    expect(checkNodeId(def, 'end', indexOfNode(def, 'officer_review'))?.code).toBe('duplicate_id')
    expect(checkNodeId(def, 'officer_review', indexOfNode(def, 'officer_review'))).toBeNull()
    expect(checkNodeId(def, '', null)?.code).toBe('empty_id')
    expect(checkEdgeId(def, 'e1', e3)?.code).toBe('duplicate_id')
    expect(checkEdgeId(def, 'e3', e3)).toBeNull()
    expect(checkEdgeId(def, 'e9', null)).toBeNull()
  })
})

describe('Decision: generated ids', () => {
  it('Decision: nodes get `<type>_<n>` and edges `e<n>`, with the smallest unused n ≥ 1', async () => {
    const def = await definitionOf('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
    expect(nextNodeId(def, 'GATEWAY')).toBe('gateway_1')
    expect(nextNodeId(def, 'TASK')).toBe('task_1')
    expect(nextNodeId(def, 'END')).toBe('end_1')
    expect(nextEdgeId(def)).toBe('e3')

    const gapped: WorkflowDefinition = {
      ...def,
      nodes: [...def.nodes, { id: 'gateway_1', type: 'GATEWAY' }, { id: 'gateway_3', type: 'GATEWAY' }],
      edges: [def.edges[0], { id: 'e3', source_id: 'start', target_id: 'end' }],
    }
    expect(nextNodeId(gapped, 'GATEWAY')).toBe('gateway_2')
    expect(nextEdgeId(gapped)).toBe('e2')
  })

  it('Decision: addNode and connect use the generated ids, and new entries are appended', async () => {
    const def = await definitionOf('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
    const s: EditorState = { definition: def, positions: new Map() }
    const cut = ok(deleteEdge(s, indexOfEdge(def, 'e2')))
    const added = ok(addNode(cut.state, { type: 'GATEWAY', gatewayType: 'EXCLUSIVE_SPLIT' }, { x: 400, y: 200 }))
    const gateway = added.state.definition.nodes[3]
    expect(gateway).toEqual({ id: 'gateway_1', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' })
    expect(Object.keys(gateway)).toEqual(['id', 'type', 'gateway_type'])
    expect(added.state.positions.get('gateway_1')).toEqual({ x: 400, y: 200 })

    const c1 = ok(connect(added.state, 1, 'gateway_1'))
    const c2 = ok(connect(c1.state, 3, 'end'))
    expect(c2.state.definition.edges).toEqual([
      def.edges[0],
      { id: 'e2', source_id: 'review_application', target_id: 'gateway_1' },
      { id: 'e3', source_id: 'gateway_1', target_id: 'end' },
    ])
    expect(c2.selection).toEqual({ element: 'edge', index: 2, id: 'e3' })

    const task = ok(addNode(s, { type: 'TASK', taskTemplateId: 'npqs-visual-sample-draw--review' }, { x: 0, y: 0 }))
    expect(task.state.definition.nodes[3]).toEqual({
      id: 'task_1',
      type: 'TASK',
      task_template_id: 'npqs-visual-sample-draw--review',
    })
  })

  it('Decision: connecting to a node id that doesn’t exist is refused', async () => {
    const def = await definitionOf('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
    const refusal = refused(connect({ definition: def, positions: new Map() }, 0, 'nowhere'))
    expect(refusal.code).toBe('unknown_node')
    expect(refusal.field).toBe('edge_target')
  })
})
