import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from '@/domain/artifacts/types'
import type { NodePosition } from '@/domain/editorMeta'
import { findRegions } from '@/domain/workflowRegions'
import { layoutWorkflow, type NodeBox, type Point, type WorkflowLayout } from '@/canvas/graph/layout'
import { ARRIVAL, FAN, JOG, LEAD, isClear } from '@/canvas/graph/orthogonal'
import { RUN_CLEARANCE } from '@/canvas/graph/tidy'
import { buildWorkflowGraph, type WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { loadFixture, workflowDefinition } from '@/test/acceptance/canvasApp'

const node = (id: string, type: string, extra: Partial<WorkflowNode> = {}): WorkflowNode => ({ id, type, ...extra })
const edge = (id: string, source_id: string, target_id: string, condition?: string): WorkflowEdge =>
  condition === undefined ? { id, source_id, target_id } : { id, source_id, target_id, condition }

/**
 * The shape of tnsw/customs/4-create_cdn/branch_workflow.json: a gateway whose "true" edge goes straight to End and
 * whose "not true" edge goes through wait_ack to End.
 */
const branch: WorkflowDefinition = {
  id: 'branch',
  nodes: [
    node('start', 'START'),
    node('create_cdn', 'TASK', { task_template_id: 't' }),
    node('cancelled_check', 'GATEWAY', { gateway_type: 'EXCLUSIVE_SPLIT' }),
    node('wait_ack', 'TASK', { task_template_id: 't' }),
    node('end', 'END'),
  ],
  edges: [
    edge('e1', 'start', 'create_cdn'),
    edge('e2', 'create_cdn', 'cancelled_check'),
    edge('e_cancelled', 'cancelled_check', 'end', 'userform.cancel_cdn == true'),
    edge('e_to_wait_ack', 'cancelled_check', 'wait_ack', 'userform.cancel_cdn != true'),
    edge('e3', 'wait_ack', 'end'),
  ],
}

const length = (a: Point, b: Point): number => Math.abs(b.x - a.x) + Math.abs(b.y - a.y)

function boxOf(layout: WorkflowLayout, id: string): NodeBox {
  const box = layout.boxes.find((b) => b.id === id)
  if (box === undefined) throw new Error(`no box ${id}`)
  return box
}

function pointsOf(graph: WorkflowGraph, layout: WorkflowLayout, id: string): Point[] {
  const e = graph.edges.find((x) => x.id === id)
  const route = e === undefined ? undefined : layout.routes.get(e.index)
  if (route === undefined) throw new Error(`no route ${id}`)
  return route.points
}

/** Every way a left-to-right route breaks the clean-route rules, as `edge: rule`. */
function untidy(graph: WorkflowGraph, layout: WorkflowLayout): string[] {
  const found: string[] = []
  for (const e of graph.edges) {
    const route = layout.routes.get(e.index)
    const s = layout.byIndex.get(e.source)
    const t = layout.byIndex.get(e.target)
    if (route === undefined || s === undefined || t === undefined || route.kind !== 'direct') continue
    const p = route.points
    const n = p.length
    if (p[0].x !== s.x + s.width / 2 || p[0].y !== s.y) found.push(`${e.id}: leaves off its handle`)
    if (p[n - 1].x !== t.x - t.width / 2 || p[n - 1].y !== t.y) found.push(`${e.id}: arrives off its handle`)
    if (p[0].y !== p[1].y || p[n - 2].y !== p[n - 1].y) found.push(`${e.id}: an end is not horizontal`)
    if (n > 2 && length(p[0], p[1]) < LEAD) found.push(`${e.id}: leaves by less than LEAD`)
    if (n > 2 && length(p[n - 2], p[n - 1]) < ARRIVAL) found.push(`${e.id}: arrives by less than ARRIVAL`)
    for (let k = 0; k + 1 < n; k++) {
      if (n > 2 && length(p[k], p[k + 1]) < JOG) found.push(`${e.id}: jog at ${k}`)
    }
    if (n > 4) found.push(`${e.id}: ${n - 2} bends`)
    if (!isClear(p, layout.boxes)) found.push(`${e.id}: crosses a box`)
  }
  return found
}

describe('clean routes on the gateway with a straight "true" edge and a "not true" detour (the screenshot)', () => {
  const graph = buildWorkflowGraph(branch)
  const layout = layoutWorkflow(graph)

  it('draws the trunk from the gateway to End as one straight line', () => {
    const gateway = boxOf(layout, 'cancelled_check')
    const end = boxOf(layout, 'end')
    expect(gateway.y).toBe(end.y)
    expect(pointsOf(graph, layout, 'e_cancelled')).toEqual([
      { x: gateway.x + gateway.width / 2, y: gateway.y },
      { x: end.x - end.width / 2, y: end.y },
    ])
  })

  it('keeps wait_ack RUN_CLEARANCE clear of the trunk', () => {
    const task = boxOf(layout, 'wait_ack')
    const end = boxOf(layout, 'end')
    expect(end.y - (task.y + task.height / 2)).toBeGreaterThanOrEqual(RUN_CLEARANCE)
  })

  it('turns the branch once next to the gateway, and enters wait_ack horizontally at its handle', () => {
    const gateway = boxOf(layout, 'cancelled_check')
    const task = boxOf(layout, 'wait_ack')
    const corner = gateway.x + gateway.width / 2 + FAN
    expect(pointsOf(graph, layout, 'e_to_wait_ack')).toEqual([
      { x: gateway.x + gateway.width / 2, y: gateway.y },
      { x: corner, y: gateway.y },
      { x: corner, y: task.y },
      { x: task.x - task.width / 2, y: task.y },
    ])
  })

  it('joins wait_ack’s exit to the trunk next to End, at the same handle point', () => {
    const task = boxOf(layout, 'wait_ack')
    const end = boxOf(layout, 'end')
    const corner = end.x - end.width / 2 - FAN
    const exit = pointsOf(graph, layout, 'e3')
    expect(exit).toEqual([
      { x: task.x + task.width / 2, y: task.y },
      { x: corner, y: task.y },
      { x: corner, y: end.y },
      { x: end.x - end.width / 2, y: end.y },
    ])
    expect(exit[exit.length - 1]).toEqual(pointsOf(graph, layout, 'e_cancelled').at(-1))
  })

  it('breaks no clean-route rule', () => {
    expect(untidy(graph, layout)).toEqual([])
  })

  it('gives the same layout on every run', () => {
    const again = layoutWorkflow(buildWorkflowGraph(branch))
    expect([...again.routes]).toEqual([...layout.routes])
    expect(again.boxes).toEqual(layout.boxes)
  })
})

describe('the same routing for stored centres, and for collapsed regions', () => {
  it('routes stored centres equal to the automatic ones exactly as the automatic layout', () => {
    const graph = buildWorkflowGraph(branch)
    const auto = layoutWorkflow(graph)
    const stored = new Map<string, NodePosition>(auto.boxes.map((b) => [b.id, { x: b.x, y: b.y }]))
    const placed = layoutWorkflow(graph, stored)
    expect(placed.boxes.every((b) => b.placed === 'stored')).toBe(true)
    expect([...placed.routes]).toEqual([...auto.routes])
  })

  it('keeps stored centres as they are and routes cleanly between them', () => {
    const graph = buildWorkflowGraph(branch)
    const stored = new Map<string, NodePosition>([
      ['start', { x: 0, y: 0 }],
      ['create_cdn', { x: 260, y: 0 }],
      ['cancelled_check', { x: 560, y: 0 }],
      ['wait_ack', { x: 900, y: -140 }],
      ['end', { x: 1300, y: 0 }],
    ])
    const layout = layoutWorkflow(graph, stored)
    for (const [id, centre] of stored) expect({ x: boxOf(layout, id).x, y: boxOf(layout, id).y }).toEqual(centre)
    expect(untidy(graph, layout)).toEqual([])
    expect(pointsOf(graph, layout, 'e_cancelled')).toHaveLength(2)
  })

  it('routes a collapsed view by the same rules', () => {
    const definition: WorkflowDefinition = {
      id: 'w',
      nodes: [
        node('start', 'START'),
        node('s1', 'GATEWAY', { gateway_type: 'BATCH_SPLIT' }),
        node('a', 'TASK'),
        node('b', 'TASK'),
        node('j1', 'GATEWAY', { gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 's1' } }),
        node('g', 'GATEWAY', { gateway_type: 'EXCLUSIVE_SPLIT' }),
        node('c', 'TASK'),
        node('end', 'END'),
      ],
      edges: [
        edge('e0', 'start', 's1'),
        edge('e1', 's1', 'a'),
        edge('e2', 's1', 'b'),
        edge('e3', 'a', 'j1'),
        edge('e4', 'b', 'j1'),
        edge('e5', 'j1', 'g'),
        edge('e6', 'g', 'end', 'x == 1'),
        edge('e7', 'g', 'c', 'x != 1'),
        edge('e8', 'c', 'end'),
      ],
    }
    const graph = buildWorkflowGraph(definition)
    const layout = layoutWorkflow(graph, new Map(), { regions: findRegions(definition), collapsed: new Set([1]) })
    expect(layout.regionBoxes).toHaveLength(1)
    expect(untidy(graph, layout)).toEqual([])
  })
})

describe('clean routes on real macros, placed automatically', () => {
  for (const id of ['npqs-export-phytosanitary-reg', 'sltb-blendsheet-approval', 'trade-export']) {
    it(`${id}: no jog, no short arrival, no end off its handle`, async () => {
      const { workspace } = await loadFixture('workspace-tnsw-macros')
      const graph = buildWorkflowGraph(workflowDefinition(workspace, 'tnsw', id))
      const layout = layoutWorkflow(graph)
      // Routes that search around a box may bend more than twice; every other rule holds for all of them.
      expect(untidy(graph, layout).filter((f) => !f.endsWith('bends'))).toEqual([])
    })
  }
})
