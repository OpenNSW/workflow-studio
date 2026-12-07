import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from '@/domain/artifacts/types'
import type { NodePosition } from '@/domain/editorMeta'
import { findRegions } from '@/domain/workflowRegions'
import { labelReach, layoutWorkflow, type NodeBox, type Point, type WorkflowLayout } from '@/canvas/graph/layout'
import { ARRIVAL, FAN, JOG, LEAD, isClear, simplify } from '@/canvas/graph/orthogonal'
import { PARALLEL_GAP, RUN_CLEARANCE } from '@/canvas/graph/tidy'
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
  return simplify(route.points)
}

/** Every way a left-to-right route breaks the clean-route rules, as `edge: rule`. */
function untidy(graph: WorkflowGraph, layout: WorkflowLayout): string[] {
  const found: string[] = []
  for (const e of graph.edges) {
    const route = layout.routes.get(e.index)
    const s = layout.byIndex.get(e.source)
    const t = layout.byIndex.get(e.target)
    if (route === undefined || s === undefined || t === undefined || route.kind !== 'direct') continue
    // A label splits the run it sits on with a point in line; only the corners count here.
    const p = simplify(route.points)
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

/** A label's pill as the canvas draws it (see `labelReach`), 20 px high. */
function pillOf(e: { condition: string | null; order: number | null }, at: Point) {
  const half = labelReach(e.condition, e.order) ?? 0
  return { minX: at.x - half, maxX: at.x + half, minY: at.y - 10, maxY: at.y + 10 }
}

/** Every way a label breaks the label rules, as `edge: rule`. */
function labelProblems(graph: WorkflowGraph, layout: WorkflowLayout): string[] {
  const found: string[] = []
  const pills: { id: string; r: ReturnType<typeof pillOf> }[] = []
  for (const e of graph.edges) {
    const route = layout.routes.get(e.index)
    if (route === undefined || (e.condition === null && e.order === null)) continue
    const r = pillOf(e, route.label)
    pills.push({ id: e.id, r })
    const p = route.points
    const k = p.findIndex(
      (q, i) =>
        i + 1 < p.length && (q.x + p[i + 1].x) / 2 === route.label.x && (q.y + p[i + 1].y) / 2 === route.label.y,
    )
    if (k < 0) found.push(`${e.id}: not at a segment midpoint`)
    else if (p[k].x === p[k + 1].x) found.push(`${e.id}: on a vertical segment`)
    for (const b of layout.boxes) {
      const hit =
        b.x - b.width / 2 < r.maxX &&
        r.minX < b.x + b.width / 2 &&
        b.y - b.height / 2 < r.maxY &&
        r.minY < b.y + b.height / 2
      if (hit) found.push(`${e.id}: covers ${b.id}`)
    }
    for (const o of graph.edges) {
      if (o.index === e.index) continue
      const q = layout.routes.get(o.index)?.points ?? []
      for (let i = 0; i + 1 < q.length; i++) {
        const [a, b] = [q[i], q[i + 1]]
        const xs = [Math.min(a.x, b.x), Math.max(a.x, b.x)]
        const ys = [Math.min(a.y, b.y), Math.max(a.y, b.y)]
        if (a.y === b.y && a.y === route.label.y && xs[0] < r.maxX && r.minX < xs[1])
          found.push(`${e.id}: shares a run with ${o.id}`)
        else if (
          xs[0] < r.maxX &&
          r.minX < xs[1] + (a.x === b.x ? 0.001 : 0) &&
          ys[0] < r.maxY &&
          r.minY < ys[1] + (a.y === b.y ? 0.001 : 0)
        )
          found.push(`${e.id}: cut by ${o.id}`)
      }
    }
  }
  pills.forEach((a, i) =>
    pills.slice(i + 1).forEach((b) => {
      if (a.r.minX < b.r.maxX && b.r.minX < a.r.maxX && a.r.minY < b.r.maxY && b.r.minY < a.r.maxY)
        found.push(`${a.id}: overlaps ${b.id}`)
    }),
  )
  return [...new Set(found)]
}

const long = (value: string) => `item.inspection_type == 'visual' && item.lab_sample_method == '${value}'`

describe('labels on a fan-out', () => {
  // A split with five long-labelled branches to tasks at different heights and a bypass to the join, as in the NPQS
  // macro's route_split.
  const fan: WorkflowDefinition = {
    id: 'fan',
    nodes: [
      node('start', 'START'),
      node('split', 'GATEWAY', { gateway_type: 'EXCLUSIVE_SPLIT' }),
      ...['a', 'b', 'c', 'd', 'e'].map((id) => node(id, 'TASK', { task_template_id: 't' })),
      node('join', 'GATEWAY', { gateway_type: 'EXCLUSIVE_JOIN' }),
      node('end', 'END'),
    ],
    edges: [
      edge('e0', 'start', 'split'),
      ...['a', 'b', 'c', 'd', 'e'].map((id) => edge(`to_${id}`, 'split', id, long(`drawn_at_site_${id}`))),
      edge('bypass', 'split', 'join', 'item.inspection_type == nil'),
      ...['a', 'b', 'c', 'd', 'e'].map((id) => edge(`${id}_join`, id, 'join')),
      edge('done', 'join', 'end'),
    ],
  }
  const graph = buildWorkflowGraph(fan)
  const layout = layoutWorkflow(graph)

  it('puts each branch label on its own last run, clear of every route, node and other label', () => {
    expect(labelProblems(graph, layout)).toEqual([])
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      const points = simplify(pointsOf(graph, layout, `to_${id}`))
      const e = graph.edges.find((x) => x.id === `to_${id}`)!
      const label = layout.routes.get(e.index)!.label
      const last = points[points.length - 2]
      expect(label.y, id).toBe(points[points.length - 1].y)
      expect(label.x, id).toBeGreaterThan(last.x)
    }
  })

  it('keeps the routes clean', () => {
    expect(untidy(graph, layout).filter((f) => !f.endsWith('bends'))).toEqual([])
  })
})

describe('labels on edges that share both ends', () => {
  const twins: WorkflowDefinition = {
    id: 'twins',
    nodes: [node('start', 'START'), node('check', 'GATEWAY', { gateway_type: 'EXCLUSIVE_SPLIT' }), node('end', 'END')],
    edges: [
      edge('e0', 'start', 'check'),
      edge('pass', 'check', 'end', "result == 'pass'"),
      edge('fail', 'check', 'end', "result == 'fail'"),
    ],
  }

  it('draws the second edge on a lane PARALLEL_GAP off the first, so the two labels have runs of their own', () => {
    const graph = buildWorkflowGraph(twins)
    const layout = layoutWorkflow(graph)
    const pass = pointsOf(graph, layout, 'pass')
    const fail = pointsOf(graph, layout, 'fail')
    expect(pass).toHaveLength(2)
    expect(fail).toHaveLength(6)
    expect(Math.abs(fail[2].y - pass[0].y)).toBe(PARALLEL_GAP)
    expect(fail[0]).toEqual(pass[0])
    expect(fail[fail.length - 1]).toEqual(pass[1])
    expect(labelProblems(graph, layout)).toEqual([])
    expect(untidy(graph, layout).filter((f) => !f.endsWith('bends'))).toEqual([])
  })
})

describe('labels on edges that join one target', () => {
  // Three gateways in a row each send a labelled edge to one join, as in the SLTB macro's approval join.
  const joins: WorkflowDefinition = {
    id: 'joins',
    nodes: [
      node('start', 'START'),
      node('g1', 'GATEWAY', { gateway_type: 'EXCLUSIVE_SPLIT' }),
      node('t1', 'TASK', { task_template_id: 't' }),
      node('g2', 'GATEWAY', { gateway_type: 'EXCLUSIVE_SPLIT' }),
      node('t2', 'TASK', { task_template_id: 't' }),
      node('g3', 'GATEWAY', { gateway_type: 'EXCLUSIVE_SPLIT' }),
      node('t3', 'TASK', { task_template_id: 't' }),
      node('join', 'GATEWAY', { gateway_type: 'EXCLUSIVE_JOIN' }),
      node('end', 'END'),
    ],
    edges: [
      edge('e0', 'start', 'g1'),
      edge('g1_on', 'g1', 't1', "a == 'more'"),
      edge('g1_skip', 'g1', 'join', "a == 'skip_the_rest'"),
      edge('t1_on', 't1', 'g2'),
      edge('g2_on', 'g2', 't2', "b == 'more'"),
      edge('g2_skip', 'g2', 'join', "b == 'skip_the_rest'"),
      edge('t2_on', 't2', 'g3'),
      edge('g3_on', 'g3', 't3', "c == 'more'"),
      edge('g3_skip', 'g3', 'join', "c == 'skip_the_rest'"),
      edge('t3_on', 't3', 'end'),
      edge('done', 'join', 'end'),
    ],
  }

  it('gives every joining label a run no other route runs along or cuts', () => {
    const graph = buildWorkflowGraph(joins)
    const layout = layoutWorkflow(graph)
    expect(labelProblems(graph, layout)).toEqual([])
    const join = boxOf(layout, 'join')
    for (const id of ['g1_skip', 'g2_skip', 'g3_skip']) {
      const points = pointsOf(graph, layout, id)
      expect(points.at(-1), id).toEqual({ x: join.x - join.width / 2, y: join.y })
      expect(points.length - 2, id).toBeLessThanOrEqual(4)
    }
    expect(untidy(graph, layout).filter((f) => !f.endsWith('bends'))).toEqual([])
  })
})

describe('lanes for labelled edges that join one target', () => {
  it('sltb-blendsheet-approval: the joiners run on nested lanes and step onto the join’s line FAN before it', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-macros')
    const graph = buildWorkflowGraph(workflowDefinition(workspace, 'tnsw', 'sltb-blendsheet-approval'))
    const layout = layoutWorkflow(graph)
    const join = boxOf(layout, 'sltb_approval_join')
    const step = { x: join.x - join.width / 2 - FAN, y: join.y }
    const lanes = ['e_no_tasting', 'e_tasting_approve', 'e_lab_pass', 'e_lab_fee_partial'].map((id) =>
      pointsOf(graph, layout, id),
    )
    // Each turns later than the one before and runs PARALLEL_GAP further from the line, so none crosses another.
    lanes.forEach((lane, k) => {
      expect(lane).toHaveLength(6)
      expect(lane[4]).toEqual(step)
      expect(Math.abs(join.y - lane[3].y)).toBe((k + 1) * PARALLEL_GAP)
      if (k > 0) expect(lane[2].x).toBeGreaterThan(lanes[k - 1][2].x)
    })
    expect(labelProblems(graph, layout)).toEqual([])
  })
})

describe('straight edges where they can be', () => {
  it('npqs-export-phytosanitary-reg: the transmit → "Replacement Sent" chain and the fee-paid branch are straight', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-macros')
    const graph = buildWorkflowGraph(workflowDefinition(workspace, 'tnsw', 'npqs-export-phytosanitary-reg'))
    const layout = layoutWorkflow(graph)
    for (const id of ['e_replacement_sent', 'e_next_action_replacement_paid', 'e_replacement_paid']) {
      expect(pointsOf(graph, layout, id), id).toHaveLength(2)
    }
  })
})

describe('labels on real macros, placed automatically', () => {
  for (const id of ['npqs-export-phytosanitary-reg', 'sltb-blendsheet-approval']) {
    it(`${id}: every label on its own run, clear of routes, nodes and other labels`, async () => {
      const { workspace } = await loadFixture('workspace-tnsw-macros')
      const graph = buildWorkflowGraph(workflowDefinition(workspace, 'tnsw', id))
      expect(labelProblems(graph, layoutWorkflow(graph))).toEqual([])
    })
  }
})
