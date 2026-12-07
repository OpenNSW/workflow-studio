// Fixtures: test/fixtures/acceptance/workspace-npqs, workspace-npqs-apply and workspace-tnsw-macros (see SOURCES.md in
// each), opened through the app over a memory store. Nodes and edges are found by their accessible names.
import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { saveEditorMeta } from '@/domain/editorMeta'
import { nodeSize } from '@/canvas/graph/layout'
import {
  breadcrumb,
  centreOf,
  drawnEdges,
  drawnNodes,
  edge,
  edgeTexts,
  expandAll,
  inspector,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
  workflowButton,
  workflowDefinition,
} from '@/test/acceptance/canvasApp'
import { trail } from '@/test/acceptance/drilldownApp'

const WF = 'npqs/npqs_visual_sample_draw/workflow.json'
const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'

function overlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return Math.abs(a.x - b.x) * 2 < a.width + b.width && Math.abs(a.y - b.y) * 2 < a.height + b.height
}

function translateOf(el: HTMLElement): { x: number; y: number } {
  const m = /translate\(\s*(-?[\d.]+)px\s*,?\s*(-?[\d.]+)px\s*\)/.exec(el.style.transform)
  expect(m, `transform of ${el.getAttribute('aria-label')}: "${el.style.transform}"`).not.toBeNull()
  return { x: Number(m![1]), y: Number(m![2]) }
}

describe('AT-1: open a macro workflow', () => {
  it('AT-1: npqs_visual_sample_draw shows 3 nodes, 2 edges, the task template id and the breadcrumb', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')

    const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(canvas, 'START start')

    expect(drawnNodes(canvas).map((n) => n.getAttribute('aria-label'))).toEqual([
      'START start',
      'TASK review_application',
      'END end',
    ])
    const edges = drawnEdges(canvas)
    expect(edges.map((e) => e.getAttribute('aria-label')).sort()).toEqual(['edge e1', 'edge e2'])
    expect(edge(canvas, 'edge e1').getAttribute('data-source')).toBe('start')
    expect(edge(canvas, 'edge e1').getAttribute('data-target')).toBe('review_application')
    expect(edge(canvas, 'edge e2').getAttribute('data-source')).toBe('review_application')
    expect(edge(canvas, 'edge e2').getAttribute('data-target')).toBe('end')

    expect(node(canvas, 'TASK review_application')).toHaveTextContent('review_application')

    const nav = breadcrumb()
    expect(trail()).toMatch(/^npqs\s*›\s*npqs_visual_sample_draw$/)
    expect(nav.querySelector('[data-crumb="npqs_visual_sample_draw"] [aria-current="page"]')).not.toBeNull()

    await user.click(within(nav).getByRole('button', { name: 'npqs' }))
    await waitFor(() => expect(workflowButton('npqs_visual_sample_draw')).toBeInTheDocument())
    expect(screen.queryByRole('region', { name: 'Workflow canvas' })).not.toBeInTheDocument()
  })
})

describe('AT-2: every node type is drawn', () => {
  it('AT-2: sltb-blendsheet-approval draws 41 nodes and 48 edges with SIGNALING, SPLIT_TASK, gateways and 5 ENDs', async () => {
    const { store } = await loadFixture('workspace-tnsw-macros')
    const { user } = await renderOpenedApp(store, 'tnsw')

    const canvas = await openWorkflow(user, 'sltb-blendsheet-approval')
    await expandAll(user, canvas, 'SIGNALING customs_1_emit_cusdec')

    expect(drawnNodes(canvas)).toHaveLength(41)
    expect(drawnEdges(canvas)).toHaveLength(48)
    node(canvas, 'SIGNALING customs_1_emit_cusdec')
    node(canvas, 'SPLIT_TASK customs_4_create_cdn')
    expect(node(canvas, 'GATEWAY customs_post_cdn_fork')).toHaveTextContent('PARALLEL_SPLIT')
    expect(node(canvas, 'GATEWAY customs_post_cdn_join')).toHaveTextContent('PARALLEL_JOIN')
    expect(node(canvas, 'GATEWAY sltb_4_collection_join')).toHaveTextContent('EXCLUSIVE_JOIN')
    const ends = drawnNodes(canvas)
      .map((n) => n.getAttribute('aria-label')!)
      .filter((name) => name.startsWith('END '))
      .sort()
    expect(ends).toEqual(
      ['end_success', 'end_rejected', 'end_tasting_rejected', 'end_lab_rejected', 'end_final_rejected']
        .map((id) => `END ${id}`)
        .sort(),
    )
  })
})

describe('AT-D2: PARALLEL_SPLIT edges carry no order number on the canvas', () => {
  it('AT-D2: out-edges of customs_post_cdn_fork show no number; out-edges of an EXCLUSIVE_SPLIT do', async () => {
    const { store, workspace } = await loadFixture('workspace-tnsw-macros')
    const definition = workflowDefinition(workspace, 'tnsw', 'sltb-blendsheet-approval')
    const { user } = await renderOpenedApp(store, 'tnsw')
    const canvas = await openWorkflow(user, 'sltb-blendsheet-approval')
    await expandAll(user, canvas, 'GATEWAY customs_post_cdn_fork')

    const parallel = drawnEdges(canvas).filter((e) => e.getAttribute('data-source') === 'customs_post_cdn_fork')
    expect(parallel.length).toBeGreaterThan(1)
    for (const e of parallel) expect(edgeTexts(e).filter((t) => /^\d+$/.test(t))).toEqual([])

    const exclusive = definition.nodes.find((n) => n.type === 'GATEWAY' && n.gateway_type === 'EXCLUSIVE_SPLIT')!
    const outIds = definition.edges.filter((e) => e.source_id === exclusive.id).map((e) => e.id)
    outIds.forEach((id, i) => expect(edgeTexts(edge(canvas, `edge ${id}`))).toContain(String(i + 1)))
  })
})

describe('AT-4: conditions, evaluation order and a loop', () => {
  it('AT-4: e_approve is 1 and e_needs_info is 2 (a loop back to applicant_submission); the inspector shows 2 of 2', async () => {
    const { store } = await loadFixture('workspace-npqs-apply')
    const { user } = await renderOpenedApp(store, 'tnsw')
    const canvas = await openWorkflow(user, 'npqs-apply-phyto-cert')
    await waitForNodes(canvas, 'GATEWAY review_gateway')

    const approve = edge(canvas, 'edge e_approve')
    expect(edgeTexts(approve)).toContain('approve')
    expect(approve.querySelector('title[data-title="condition"]')?.textContent).toBe(
      "reviewerform.review_outcome == 'approve'",
    )
    expect(edgeTexts(approve)).toContain('1')

    const needsInfo = edge(canvas, 'edge e_needs_info')
    expect(edgeTexts(needsInfo)).toContain('needs_more_info')
    expect(needsInfo.querySelector('title[data-title="condition"]')?.textContent).toBe(
      "reviewerform.review_outcome == 'needs_more_info'",
    )
    expect(edgeTexts(needsInfo)).toContain('2')
    expect(needsInfo.getAttribute('data-source')).toBe('review_gateway')
    expect(needsInfo.getAttribute('data-target')).toBe('applicant_submission')
    expect(needsInfo.querySelector('path[d]')).not.toBeNull()

    for (const id of ['e1', 'e2', 'e3']) {
      expect(edgeTexts(edge(canvas, `edge ${id}`)).filter((t) => /^\d+$/.test(t))).toEqual([])
    }

    await user.click(needsInfo)
    const panel = inspector()
    await waitFor(() => expect(textOf(panel)).toContain("reviewerform.review_outcome == 'needs_more_info'"))
    expect(textOf(panel)).toMatch(/\b2 of 2\b/)
    expect(textOf(panel)).toContain('review_gateway')
    expect(textOf(panel)).toContain('applicant_submission')
    expect(textOf(panel)).toContain('e_needs_info')
  })
})

describe('AT-6: stored positions win, missing ones are filled', () => {
  it('AT-6: start at (0, 0) and end at (600, 0) from the layout file; review_application overlaps neither', async () => {
    const { store, workspace } = await loadFixture('workspace-npqs')
    const workflow = findArtifact(workspace, { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw' })!
    await saveEditorMeta(
      store,
      workflow,
      {
        nodes: new Map([
          ['start', { x: 0, y: 0 }],
          ['end', { x: 600, y: 0 }],
        ]),
      },
      null,
    )
    expect(store.files()[LAYOUT]).toBeDefined()
    expect((await openWorkspace(store)).bundles[0].artifacts.length).toBe(workspace.bundles[0].artifacts.length)

    const { user } = await renderOpenedApp(store, 'npqs')
    const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(canvas, 'START start')

    const start = centreOf(node(canvas, 'START start'))
    const end = centreOf(node(canvas, 'END end'))
    const review = centreOf(node(canvas, 'TASK review_application'))
    expect(start).toEqual({ x: 0, y: 0 })
    expect(end).toEqual({ x: 600, y: 0 })
    expect(Number.isFinite(review.x) && Number.isFinite(review.y)).toBe(true)
    const reviewBox = { ...review, ...nodeSize('TASK') }
    expect(overlaps(reviewBox, { ...start, ...nodeSize('START') })).toBe(false)
    expect(overlaps(reviewBox, { ...end, ...nodeSize('END') })).toBe(false)
    expect(store.files()[WF]).toBe(workspace.bundles[0].artifacts.find((a) => a.path === WF)!.source!.text)
  })
})

describe('AT-9: keyboard only', () => {
  it('AT-9: Tab to the canvas, arrow to the second node, Enter selects it, Escape clears', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    workflowButton('npqs_visual_sample_draw').focus()
    await user.keyboard('{Enter}')
    const canvas = await screen.findByRole('region', { name: 'Workflow canvas' }, { timeout: 3000 })
    await waitForNodes(canvas, 'START start')
    ;(document.activeElement as HTMLElement | null)?.blur()

    for (let i = 0; i < 30 && !canvas.contains(document.activeElement); i++) await user.tab()
    expect(document.activeElement).toBe(node(canvas, 'START start'))

    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(node(canvas, 'TASK review_application'))

    await user.keyboard('{Enter}')
    const panel = inspector()
    await waitFor(() => expect(textOf(panel)).toContain('review_application'))
    expect(textOf(panel)).toContain('npqs-visual-sample-draw--review')
    expect(textOf(panel)).not.toContain('npqs/npqs_visual_sample_draw/workflow.json')

    await user.keyboard('{Escape}')
    await waitFor(() => expect(textOf(panel)).toContain('NPQS Draw Sample (Visual Inspection)'))
    expect(textOf(panel)).toContain('npqs/npqs_visual_sample_draw/workflow.json')
    expect(textOf(panel)).not.toContain('callbackToken')
  })
})

describe('AT-10: the largest real workflow opens', () => {
  it('AT-10: npqs-export-phytosanitary-reg draws 80 nodes and 111 edges with BATCH_SPLIT and BATCH_JOIN', async () => {
    const { store } = await loadFixture('workspace-tnsw-macros')
    const { user } = await renderOpenedApp(store, 'tnsw')
    const canvas = await openWorkflow(user, 'npqs-export-phytosanitary-reg')
    await expandAll(user, canvas, 'GATEWAY lab_result_split')

    expect(drawnNodes(canvas)).toHaveLength(80)
    expect(drawnEdges(canvas)).toHaveLength(111)
    expect(node(canvas, 'GATEWAY lab_result_split')).toHaveTextContent('BATCH_SPLIT')
    expect(node(canvas, 'GATEWAY lab_result_join')).toHaveTextContent('BATCH_JOIN')
  }, 20_000)
})

describe('AT-N2: a broken edge or a repeated node id is listed, not hidden or fatal', () => {
  it("AT-N2: e2 to a missing node and a repeated id 'start' are listed under Can't draw; e1 is drawn", async () => {
    const { store } = await loadFixture('workspace-npqs', (files) => {
      const wf = JSON.parse(files[WF]) as { nodes: object[]; edges: { id: string; target_id: string }[] }
      wf.edges[1].target_id = 'finish'
      wf.nodes.push({ id: 'start', type: 'END' })
      files[WF] = JSON.stringify(wf, null, 2) + '\n'
    })
    const { user } = await renderOpenedApp(store, 'npqs')
    const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(canvas, 'START start')

    expect(screen.queryByText(/couldn.t render/i)).not.toBeInTheDocument()
    expect(drawnNodes(canvas).map((n) => n.getAttribute('aria-label'))).toEqual([
      'START start',
      'TASK review_application',
      'END end',
    ])
    expect(drawnEdges(canvas).map((e) => e.getAttribute('aria-label'))).toEqual(['edge e1'])

    const panel = inspector()
    expect(within(panel).getByText(/can.t draw/i)).toBeInTheDocument()
    const items = within(panel)
      .getAllByRole('listitem')
      .map((li) => textOf(li))
    const edgeItem = items.filter((t) => /\be2\b/.test(t))
    expect(edgeItem, "Can't draw item for edge e2").toHaveLength(1)
    expect(edgeItem[0]).toMatch(/\bfinish\b/)
    expect(edgeItem[0]).toMatch(/(^|[^\w])1([^\w]|$)/)
    const nodeItem = items.filter((t) => /\bstart\b/.test(t) && /(^|[^\w])3([^\w]|$)/.test(t))
    expect(nodeItem, "Can't draw item for node index 3").toHaveLength(1)
  })
})

describe('AT-N3: an unknown node type is drawn, not dropped', () => {
  it('AT-N3: review_application of type WAIT is drawn as an unknown-type node; both edges are drawn', async () => {
    const { store } = await loadFixture('workspace-npqs', (files) => {
      const wf = JSON.parse(files[WF]) as { nodes: { id: string; type: string }[] }
      wf.nodes[1].type = 'WAIT'
      files[WF] = JSON.stringify(wf, null, 2) + '\n'
    })
    const { user } = await renderOpenedApp(store, 'npqs')
    const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(canvas, 'START start')

    expect(drawnNodes(canvas)).toHaveLength(3)
    const wait = node(canvas, 'WAIT review_application')
    expect(textOf(wait)).toMatch(/unknown type/i)
    expect(textOf(wait)).toContain('WAIT')
    expect(
      drawnEdges(canvas)
        .map((e) => e.getAttribute('aria-label'))
        .sort(),
    ).toEqual(['edge e1', 'edge e2'])
  })
})

describe('AT-N5: an unreadable layout file falls back to the automatic layout', () => {
  it('AT-N5: a layout file holding "not json" gives a notice naming it; 3 nodes drawn; the file is unchanged', async () => {
    const { store } = await loadFixture('workspace-npqs', (files) => {
      files[LAYOUT] = 'not json'
    })
    const { user } = await renderOpenedApp(store, 'npqs')
    const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(canvas, 'START start')

    expect(drawnNodes(canvas)).toHaveLength(3)
    for (const n of drawnNodes(canvas)) {
      const c = centreOf(n)
      expect(Number.isFinite(c.x) && Number.isFinite(c.y)).toBe(true)
    }
    // The notice is one element (a callout) whose text names the file and the fallback.
    const notices = await screen.findAllByText((_, el) => {
      const t = el ? textOf(el) : ''
      return (
        el !== null &&
        t.length < 400 &&
        /automatic layout/i.test(t) &&
        t.includes('npqs/npqs_visual_sample_draw/.layout/workflow.layout')
      )
    })
    expect(notices.length).toBeGreaterThan(0)
    expect(store.files()[LAYOUT]).toBe('not json')
    expect(store.changes()).toEqual([])
  })
})

describe('AT-D4: centres are drawn as centres', () => {
  it('AT-D4: each node is translated to centre − size / 2, and e1 starts at the start box right-middle', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(canvas, 'START start')

    const kinds: Record<string, 'START' | 'TASK' | 'END'> = {
      'START start': 'START',
      'TASK review_application': 'TASK',
      'END end': 'END',
    }
    for (const [name, kind] of Object.entries(kinds)) {
      const el = node(canvas, name)
      const c = centreOf(el)
      const { width, height } = nodeSize(kind)
      const t = translateOf(el)
      expect(t.x, `${name} x`).toBeCloseTo(c.x - width / 2, 3)
      expect(t.y, `${name} y`).toBeCloseTo(c.y - height / 2, 3)
    }

    const start = centreOf(node(canvas, 'START start'))
    const path = edge(canvas, 'edge e1').querySelector('path[d]')
    expect(path).not.toBeNull()
    const m = /^\s*M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/.exec(path!.getAttribute('d')!)
    expect(m, `path d: ${path!.getAttribute('d')}`).not.toBeNull()
    expect(Number(m![1])).toBeCloseTo(start.x + nodeSize('START').width / 2, 3)
    expect(Number(m![2])).toBeCloseTo(start.y, 3)
  })
})
