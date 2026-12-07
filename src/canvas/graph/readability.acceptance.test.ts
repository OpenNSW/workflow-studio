// Acceptance tests for #21a, unit layer: readable zoom (AT-4), Find node ranking (AT-5), path highlight (AT-6), condition
// summaries (edge labels) and the collapsed layout (AT-7), on the pure canvas-graph modules.
// Fixtures: test/fixtures/acceptance/workspace-tnsw-macros (npqs_workflow.json, 80 nodes), workspace-npqs and
// workspace-npqs-apply (see SOURCES.md in each).
import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import { nodeTitle } from '@/domain/displayNames'
import { findRegions } from '@/domain/workflowRegions'
import { buildWorkflowGraph, type WorkflowGraph } from '@/canvas/graph/workflowGraph'
import {
  READABLE_ZOOM,
  ZOOM_STEP,
  fitZoom,
  layoutOrFallback,
  layoutWorkflow,
  openingViewport,
  readableFitViewport,
  type WorkflowLayout,
} from '@/canvas/graph/layout'
import { findNodes } from '@/canvas/graph/findNode'
import { pathThrough } from '@/canvas/graph/paths'
import { conditionSummary, shortenCondition } from '@/canvas/graph/format'
import { loadFixture, workflowArtifact, workflowDefinition } from '@/test/acceptance/canvasApp'

const MACRO = 'npqs-export-phytosanitary-reg'

async function macro(): Promise<{ workspace: Workspace; definition: WorkflowDefinition; graph: WorkflowGraph }> {
  const { workspace } = await loadFixture('workspace-tnsw-macros')
  const definition = workflowDefinition(workspace, 'tnsw', MACRO)
  return { workspace, definition, graph: buildWorkflowGraph(definition) }
}

const indexOf = (d: WorkflowDefinition, id: string): number => d.nodes.findIndex((n) => n.id === id)
const edgeIndex = (d: WorkflowDefinition, id: string): number => d.edges.findIndex((e) => e.id === id)
const idsOf = (d: WorkflowDefinition, indices: Iterable<number>): string[] => [...indices].map((i) => d.nodes[i].id)

function titles(workspace: Workspace, graph: WorkflowGraph): Map<number, string> {
  const index = buildReferenceIndex(workspace)
  const artifact = workflowArtifact(workspace, 'tnsw', MACRO)
  return new Map(graph.nodes.map((n) => [n.index, nodeTitle(workspace, index, artifact, n.index)]))
}

/** The screen rectangle of the node at `index` under `view`. */
function onScreen(layout: WorkflowLayout, index: number, view: { x: number; y: number; zoom: number }) {
  const box = layout.byIndex.get(index)!
  return {
    left: (box.x - box.width / 2) * view.zoom + view.x,
    right: (box.x + box.width / 2) * view.zoom + view.x,
    top: (box.y - box.height / 2) * view.zoom + view.y,
    bottom: (box.y + box.height / 2) * view.zoom + view.y,
  }
}

describe('AT-4 (unit): the largest workflow opens and fits at a readable zoom', () => {
  // The canvas beside a 400 px panel at 1024×768.
  const SIZE = { width: 624, height: 700 }

  it('AT-4: READABLE_ZOOM is 0.75 and a zoom step is ×1.5', () => {
    expect(READABLE_ZOOM).toBe(0.75)
    expect(ZOOM_STEP).toBe(1.5)
  })

  it('AT-4: npqs_workflow.json opens at READABLE_ZOOM with START 40 px from the left, centred vertically', async () => {
    const { definition, graph } = await macro()
    const layout = layoutWorkflow(graph)
    expect(fitZoom(layout, SIZE)).toBeLessThan(READABLE_ZOOM)
    const view = openingViewport(graph, layout, SIZE)!
    expect(view.zoom).toBe(READABLE_ZOOM)
    const start = onScreen(layout, indexOf(definition, 'start'), view)
    expect(start.left).toBeCloseTo(40, 5)
    expect((start.top + start.bottom) / 2).toBeCloseTo(SIZE.height / 2, 5)
  })

  it('AT-4: Fit (readableFitViewport) on npqs_workflow.json stays in [READABLE_ZOOM, 1] with START on screen at the left', async () => {
    const { definition, graph } = await macro()
    const layout = layoutWorkflow(graph)
    const view = readableFitViewport(graph, layout, SIZE)!
    expect(view).not.toBeNull()
    expect(view.zoom).toBeGreaterThanOrEqual(READABLE_ZOOM)
    expect(view.zoom).toBeLessThanOrEqual(1)
    const start = onScreen(layout, indexOf(definition, 'start'), view)
    expect(start.left).toBeGreaterThanOrEqual(0)
    expect(start.right).toBeLessThan(SIZE.width / 2)
  })

  it('AT-4: a small workflow that fits is centred whole, at no more than zoom 1', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const graph = buildWorkflowGraph(workflowDefinition(workspace, 'npqs', 'npqs_visual_sample_draw'))
    const layout = layoutWorkflow(graph)
    const size = { width: 1024, height: 768 }
    const view = readableFitViewport(graph, layout, size)!
    expect(view.zoom).toBeGreaterThanOrEqual(READABLE_ZOOM)
    expect(view.zoom).toBeLessThanOrEqual(1)
    const { minX, minY, maxX, maxY } = layout.bounds
    expect(((minX + maxX) / 2) * view.zoom + view.x).toBeCloseTo(size.width / 2, 5)
    expect(((minY + maxY) / 2) * view.zoom + view.y).toBeCloseTo(size.height / 2, 5)
  })

  it('AT-4: a container with no area has no readable fit', async () => {
    const { graph } = await macro()
    expect(readableFitViewport(graph, layoutWorkflow(graph), { width: 0, height: 700 })).toBeNull()
  })
})

describe('AT-5 (unit): findNodes ranks an exact match first, then file order', () => {
  it('AT-5: "perform lab test" finds n2_1_lab_testing first (an exact title), then the resubmitted test', async () => {
    const { workspace, definition, graph } = await macro()
    const found = findNodes(graph, titles(workspace, graph), 'perform lab test')
    expect(found.map((f) => f.id)).toEqual(['n2_1_lab_testing', 'n2_1b_lab_resubmit_test'])
    expect(found[0]).toEqual({
      index: indexOf(definition, 'n2_1_lab_testing'),
      id: 'n2_1_lab_testing',
      title: 'Perform Lab Test',
      inRegion: null,
    })
  })

  it('AT-5: with no exact match the results are in file order ("lab test" finds route_split first)', async () => {
    const { workspace, graph } = await macro()
    const found = findNodes(graph, titles(workspace, graph), 'lab test')
    expect(found[0].id).toBe('route_split')
    const indices = found.map((f) => f.index)
    expect(indices).toEqual([...indices].sort((a, b) => a - b))
  })

  it('AT-5: matches every word in the title, id or task_template_id, split on space, _, - and .', async () => {
    const { workspace, graph } = await macro()
    const t = titles(workspace, graph)
    expect(findNodes(graph, t, 'npqs-lab-testing').map((f) => f.id)).toEqual([
      'n2_1_lab_testing',
      'n2_1b_lab_resubmit_test',
    ])
    expect(findNodes(graph, t, 'LAB_RESULT_SPLIT')[0].id).toBe('lab_result_split')
    expect(findNodes(graph, t, 'lab.result join').map((f) => f.id)).toEqual(['lab_result_join', 'route_join'])
    expect(findNodes(graph, t, 'no such node here')).toEqual([])
  })

  it('AT-5: at most `limit` results, 20 by default; a hidden node reports its region', async () => {
    const { workspace, definition, graph } = await macro()
    const t = titles(workspace, graph)
    expect(findNodes(graph, t, 'e')).toHaveLength(20)
    expect(findNodes(graph, t, 'e', undefined, 3)).toHaveLength(3)
    const lab = indexOf(definition, 'lab_result_split')
    const hidden = new Map([[indexOf(definition, 'n2_1b_lab_resubmit_test'), lab]])
    const found = findNodes(graph, t, 'perform lab test', hidden)
    expect(found.map((f) => [f.id, f.inRegion])).toEqual([
      ['n2_1_lab_testing', null],
      ['n2_1b_lab_resubmit_test', lab],
    ])
  })
})

describe('AT-6 (unit): pathThrough', () => {
  it('AT-6: n2_1_lab_testing lights its upstream and downstream paths; the other branches of route_split stay dim', async () => {
    const { definition, graph } = await macro()
    const index = indexOf(definition, 'n2_1_lab_testing')
    const path = pathThrough(graph, { element: 'node', index, id: 'n2_1_lab_testing' })!
    const off = [
      'n_visual_sample_collect',
      'n_visual_sample_officer_draw',
      'n_visual_sample_inspection',
      'visual_sample_result_split',
      'visual_sample_result_join',
      'n_visual_sample_escalated_consignment',
      'visual_sample_escalated_result_split',
      'visual_sample_escalated_result_join',
      'n_visual_consignment_flow',
      'visual_consignment_result_split',
      'visual_consignment_result_join',
      'n5_0_visual_inspection',
      'visual_system_result_split',
      'visual_system_result_join',
    ]
    expect(idsOf(definition, path.nodes).sort()).toEqual(
      definition.nodes
        .map((n) => n.id)
        .filter((id) => !off.includes(id))
        .sort(),
    )
    for (const id of ['e_start', 'e_apply_to_route_split', 'e_route_to_draw', 'e_lab_testing_to_split']) {
      expect(path.edges.has(edgeIndex(definition, id)), id).toBe(true)
    }
    for (const id of ['e_route_to_sample', 'e_route_to_consign', 'e_docs_needs_info']) {
      expect(path.edges.has(edgeIndex(definition, id)), id).toBe(false)
    }
  })

  it('AT-6: a loop back to an earlier node doesn’t light the whole loop; nothing selected is no path', async () => {
    const { workspace } = await loadFixture('workspace-npqs-apply')
    const definition = workflowDefinition(workspace, 'tnsw', 'npqs-apply-phyto-cert')
    const graph = buildWorkflowGraph(definition)
    const path = pathThrough(graph, { element: 'node', index: 2, id: 'officer_review' })!
    expect(idsOf(definition, path.nodes).sort()).toEqual(
      ['applicant_submission', 'end', 'officer_review', 'review_gateway', 'start'].sort(),
    )
    expect(path.edges.has(edgeIndex(definition, 'e_needs_info'))).toBe(false)
    expect(path.edges.has(edgeIndex(definition, 'e_approve'))).toBe(true)
    expect(pathThrough(graph, null)).toBeNull()
  })
})

describe('Design: conditionSummary', () => {
  it('summarises a comparison to its value', () => {
    expect(conditionSummary("reviewerform.review_outcome == 'approve'")).toBe('approve')
    expect(conditionSummary("reviewerform.review_outcome == 'needs_more_info'")).toBe('needs_more_info')
    expect(conditionSummary("x != 'v'")).toBe('not v')
    expect(conditionSummary("item.lab_sample_method in [nil, 'drop_off_npqs', 'drop_off_pqs']")).toBe(
      'none/drop_off_npqs/drop_off_pqs',
    )
    expect(conditionSummary('payment.amount >= 5')).toBe('>= 5')
  })

  it('joins && with " · " and || with " or "', () => {
    expect(conditionSummary("item.inspection_type == 'lab' && item.lab_sample_method == 'drawn_at_site'")).toBe(
      'lab · drawn_at_site',
    )
    expect(conditionSummary("a == 'x' || a == 'y'")).toBe('x or y')
  })

  it('anything else is the condition shortened to 32 characters; a summary never passes 32', () => {
    const odd = 'size(item.documents) > threshold.value + item.extra_allowance'
    expect(conditionSummary(odd)).toBe(shortenCondition(odd, 32))
    const long =
      "item.inspection_type == 'visual' && item.visual_approach == 'sample' && item.visual_sample_method in [nil, 'drop_off']"
    expect(Array.from(conditionSummary(long)).length).toBeLessThanOrEqual(32)
  })
})

describe('AT-7 (unit): the collapsed layout', () => {
  it('AT-7: collapsing the lab result region draws one box for it and none of its members; edges inside go', async () => {
    const { definition, graph } = await macro()
    const regions = findRegions(definition)
    const lab = indexOf(definition, 'lab_result_split')
    const stored = new Map([['start', { x: 9999, y: 9999 }]])
    const layout = layoutWorkflow(graph, stored, { regions, collapsed: new Set([lab]) })

    expect(layout.collapsedView).toBe(true)
    const members = regions.find((r) => r.split === lab)!.members
    expect([...layout.hidden].sort((a, b) => a - b)).toEqual([...members].sort((a, b) => a - b))
    expect(layout.boxes.some((b) => layout.hidden.has(b.index))).toBe(false)
    expect(layout.boxes).toHaveLength(80 - members.length)
    expect(layout.regionBoxes).toHaveLength(1)
    const box = layout.regionBoxes[0]
    expect(box).toMatchObject({ split: lab, width: 240, height: 72 })
    const { minX, minY, maxX, maxY } = layout.bounds
    expect(box.x - box.width / 2).toBeGreaterThanOrEqual(minX)
    expect(box.x + box.width / 2).toBeLessThanOrEqual(maxX)
    expect(box.y - box.height / 2).toBeGreaterThanOrEqual(minY)
    expect(box.y + box.height / 2).toBeLessThanOrEqual(maxY)

    expect(layout.routes.has(edgeIndex(definition, 'e_lab_testing_to_split'))).toBe(true)
    expect(layout.routes.has(edgeIndex(definition, 'e_lab_result_join_to_treatment_split'))).toBe(true)
    const inside = definition.edges.filter(
      (e) => members.includes(indexOf(definition, e.source_id)) && members.includes(indexOf(definition, e.target_id)),
    )
    expect(inside.length).toBeGreaterThan(0)
    for (const e of inside) expect(layout.routes.has(edgeIndex(definition, e.id)), e.id).toBe(false)

    // Stored positions are ignored while anything is collapsed.
    const start = layout.byIndex.get(indexOf(definition, 'start'))!
    expect([start.x, start.y]).not.toEqual([9999, 9999])
  })

  it('AT-7: nested collapsed regions draw only the outermost box', async () => {
    const { definition, graph } = await macro()
    const regions = findRegions(definition)
    const route = indexOf(definition, 'route_split')
    const lab = indexOf(definition, 'lab_result_split')
    const layout = layoutWorkflow(graph, new Map(), { regions, collapsed: new Set([route, lab]) })
    expect(layout.regionBoxes.map((b) => b.split)).toEqual([route])
    expect(layout.hidden.size).toBe(39)
  })

  it('AT-7: with nothing collapsed the layout is the plain one', async () => {
    const { definition, graph } = await macro()
    const regions = findRegions(definition)
    const plain = layoutWorkflow(graph)
    const layout = layoutWorkflow(graph, new Map(), { regions, collapsed: new Set() })
    expect(layout.collapsedView).toBe(false)
    expect(layout.regionBoxes).toEqual([])
    expect(layout.hidden.size).toBe(0)
    expect(layout.boxes).toEqual(plain.boxes)
    expect(layoutOrFallback(graph, new Map())).toEqual({ layout: plain, failure: null })
  })

  it('Design: region finding, a path and a collapsed layout of the corpus macro take under a second', async () => {
    const { definition, graph } = await macro()
    const began = performance.now()
    const regions = findRegions(definition)
    pathThrough(graph, { element: 'node', index: 5, id: definition.nodes[5].id })
    layoutWorkflow(graph, new Map(), { regions, collapsed: new Set(regions.map((r) => r.split)) })
    expect(performance.now() - began).toBeLessThan(1000)
  })
})
