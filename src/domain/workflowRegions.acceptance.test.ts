// Acceptance tests for #21a, unit layer: regions (split…join pairs) and the names the canvas shows for nodes and regions.
// Fixtures: test/fixtures/acceptance/workspace-tnsw-macros (npqs_workflow.json: 80 nodes, 12 BATCH regions),
// workspace-npqs and workspace-npqs-apply (see SOURCES.md in each). Synthetic definitions are built inline.
import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from '@/domain/artifacts/types'
import { buildReferenceIndex } from '@/domain/references'
import { findRegions, regionName, type WorkflowRegion } from '@/domain/workflowRegions'
import { humanizeId, nodeTitle } from '@/domain/displayNames'
import { loadFixture, workflowArtifact, workflowDefinition } from '@/test/acceptance/canvasApp'

const MACRO = 'npqs-export-phytosanitary-reg'

async function npqs(): Promise<WorkflowDefinition> {
  const { workspace } = await loadFixture('workspace-tnsw-macros')
  return workflowDefinition(workspace, 'tnsw', MACRO)
}

const idAt = (d: WorkflowDefinition, i: number): string => d.nodes[i].id
const indexOf = (d: WorkflowDefinition, id: string): number => d.nodes.findIndex((n) => n.id === id)

function regionAt(d: WorkflowDefinition, regions: WorkflowRegion[], split: string): WorkflowRegion {
  const r = regions.find((x) => x.split === indexOf(d, split))
  expect(r, `region of ${split}`).toBeDefined()
  return r!
}

const node = (id: string, type: string, extra: Partial<WorkflowNode> = {}): WorkflowNode => ({ id, type, ...extra })
const edge = (id: string, source_id: string, target_id: string): WorkflowEdge => ({ id, source_id, target_id })

describe('Design: findRegions on the corpus macro', () => {
  it('finds the 12 BATCH split/join pairs of npqs_workflow.json and nothing else', async () => {
    const d = await npqs()
    const regions = findRegions(d)
    expect(regions).toHaveLength(12)
    expect(regions.every((r) => r.kind === 'BATCH')).toBe(true)
    expect(regions.map((r) => [idAt(d, r.split), idAt(d, r.join)]).sort()).toEqual(
      [
        ['gw_treatment_split', 'gw_treatment_join'],
        ['gw_visual2_split', 'gw_visual2_join'],
        ['lab_result_split', 'lab_result_join'],
        ['n3_3_1_supervision_split', 'n3_3_1_supervision_join'],
        ['n3_4_provider_supervision_split', 'n3_4_provider_supervision_join'],
        ['route_split', 'route_join'],
        ['treatment_provider_split', 'treatment_provider_join'],
        ['visual2_required_split', 'visual2_required_join'],
        ['visual_consignment_result_split', 'visual_consignment_result_join'],
        ['visual_sample_escalated_result_split', 'visual_sample_escalated_result_join'],
        ['visual_sample_result_split', 'visual_sample_result_join'],
        ['visual_system_result_split', 'visual_system_result_join'],
      ].sort(),
    )
  })

  it('the lab result region holds its split, join and three tasks, inside route_split’s region', async () => {
    const d = await npqs()
    const regions = findRegions(d)
    const lab = regionAt(d, regions, 'lab_result_split')
    expect([...lab.members].map((i) => idAt(d, i)).sort()).toEqual(
      [
        'lab_result_join',
        'lab_result_split',
        'n2_1b_lab_resubmit_test',
        'n4_0b_lab_resubmit_draw',
        'n4_0c_lab_resubmit_officer_draw',
      ].sort(),
    )
    expect(lab.tasks).toBe(3)
    expect(lab.gateways).toBe(2)
    expect(lab.parent).toBe(indexOf(d, 'route_split'))
  })

  it('route_split’s region has 39 members, no parent, and directly nests 5 regions', async () => {
    const d = await npqs()
    const regions = findRegions(d)
    const route = regionAt(d, regions, 'route_split')
    expect(route.members).toHaveLength(39)
    expect(route.parent).toBeNull()
    expect(
      regions
        .filter((r) => r.parent === route.split)
        .map((r) => idAt(d, r.split))
        .sort(),
    ).toEqual(
      [
        'gw_treatment_split',
        'lab_result_split',
        'visual_consignment_result_split',
        'visual_sample_result_split',
        'visual_system_result_split',
      ].sort(),
    )
  })

  it('a region that takes an edge from outside into a member isn’t closed, so it isn’t a region', async () => {
    const d = await npqs()
    const opened: WorkflowDefinition = {
      ...d,
      edges: [...d.edges, edge('e_outside_in', 'n1_apply', 'n2_1b_lab_resubmit_test')],
    }
    const splits = findRegions(opened).map((r) => idAt(opened, r.split))
    expect(splits).not.toContain('lab_result_split')
    expect(splits).toContain('gw_visual2_split')
  })

  it('a member that leads outside the region, other than the join, closes nothing', async () => {
    const d = await npqs()
    const leaking: WorkflowDefinition = {
      ...d,
      edges: [...d.edges, edge('e_inside_out', 'n4_0b_lab_resubmit_draw', 'end_success')],
    }
    expect(findRegions(leaking).map((r) => idAt(leaking, r.split))).not.toContain('lab_result_split')
  })
})

describe('Design: findRegions pairs EXCLUSIVE and PARALLEL gateways', () => {
  const exclusive: WorkflowDefinition = {
    id: 'x',
    nodes: [
      node('start', 'START'),
      node('choose', 'GATEWAY', { gateway_type: 'EXCLUSIVE_SPLIT' }),
      node('a', 'TASK', { task_template_id: 't-a' }),
      node('b', 'TASK', { task_template_id: 't-b' }),
      node('merge', 'GATEWAY', { gateway_type: 'EXCLUSIVE_JOIN' }),
      node('end', 'END'),
    ],
    edges: [
      edge('e1', 'start', 'choose'),
      edge('e2', 'choose', 'a'),
      edge('e3', 'choose', 'b'),
      edge('e4', 'a', 'merge'),
      edge('e5', 'b', 'merge'),
      edge('e6', 'merge', 'end'),
    ],
  }

  it('an EXCLUSIVE_SPLIT pairs with the EXCLUSIVE_JOIN every path reaches before an END', () => {
    const [r, ...rest] = findRegions(exclusive)
    expect(rest).toEqual([])
    expect(r).toMatchObject({ kind: 'EXCLUSIVE', split: 1, join: 4, parent: null, tasks: 2, gateways: 2 })
    expect([...r.members].sort()).toEqual([1, 2, 3, 4])
  })

  it('an EXCLUSIVE_SPLIT with a branch that ends before the join has no region', () => {
    const early: WorkflowDefinition = {
      ...exclusive,
      nodes: [...exclusive.nodes, node('stop', 'END')],
      edges: exclusive.edges.map((e) => (e.id === 'e3' ? edge('e3', 'choose', 'stop') : e)),
    }
    expect(findRegions(early)).toEqual([])
  })

  it('a PARALLEL_SPLIT pairs by parallel_join.gateway_node_id', () => {
    const parallel: WorkflowDefinition = {
      ...exclusive,
      nodes: exclusive.nodes.map((n) =>
        n.id === 'choose'
          ? node('choose', 'GATEWAY', { gateway_type: 'PARALLEL_SPLIT' })
          : n.id === 'merge'
            ? node('merge', 'GATEWAY', { gateway_type: 'PARALLEL_JOIN', parallel_join: { gateway_node_id: 'choose' } })
            : n,
      ),
    }
    expect(findRegions(parallel).map((r) => [r.kind, r.split, r.join])).toEqual([['PARALLEL', 1, 4]])
  })
})

describe('Design: regionName', () => {
  it('a stored name wins, then the split’s name, then the readable split id without its split/gw word', async () => {
    const d = await npqs()
    const regions = findRegions(d)
    const lab = regionAt(d, regions, 'lab_result_split')
    expect(regionName(lab, d, new Map([['lab_result_split', 'Lab results']]))).toBe('Lab results')
    expect(regionName(lab, d)).toBe('Lab Test Result (Per Item)')
    expect(regionName(lab, d, new Map([['route_split', 'Routing']]))).toBe('Lab Test Result (Per Item)')

    const unnamed: WorkflowDefinition = {
      ...d,
      nodes: d.nodes.map((n) => {
        if (n.id !== 'lab_result_split') return n
        const copy = { ...n }
        delete copy.name
        return copy
      }),
    }
    expect(regionName(lab, unnamed)).toBe('Lab result')
  })
})

describe('Design: names, not keys', () => {
  it('humanizeId drops leading step tokens and reads as a sentence', () => {
    expect(humanizeId('n2_1_lab_testing')).toBe('Lab testing')
    expect(humanizeId('n4_0b_lab_resubmit_draw')).toBe('Lab resubmit draw')
    expect(humanizeId('applicant_submission')).toBe('Applicant submission')
    expect(humanizeId('')).toBe('(no id)')
  })

  it('nodeTitle: the node’s name, then the render config title of a macro TASK, then the readable id', async () => {
    const macros = await loadFixture('workspace-tnsw-macros')
    const macro = workflowArtifact(macros.workspace, 'tnsw', MACRO)
    const d = workflowDefinition(macros.workspace, 'tnsw', MACRO)
    expect(
      nodeTitle(macros.workspace, buildReferenceIndex(macros.workspace), macro, indexOf(d, 'n2_1_lab_testing')),
    ).toBe('Perform Lab Test')

    const npqsWs = await loadFixture('workspace-npqs')
    const draw = workflowArtifact(npqsWs.workspace, 'npqs', 'npqs_visual_sample_draw')
    expect(nodeTitle(npqsWs.workspace, buildReferenceIndex(npqsWs.workspace), draw, 1)).toBe(
      'NPQS Draw Sample (Visual Inspection)',
    )

    const apply = await loadFixture('workspace-npqs-apply')
    const applyWf = workflowArtifact(apply.workspace, 'tnsw', 'npqs-apply-phyto-cert')
    expect(nodeTitle(apply.workspace, buildReferenceIndex(apply.workspace), applyWf, 1)).toBe('Applicant submission')
  })
})
