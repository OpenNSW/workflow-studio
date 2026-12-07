import { describe, expect, it } from 'vitest'
import { OVERVIEW_FLOOR, VIEW_BUDGET, findBlocks, visibleCount } from '@/domain/workflowBlocks'
import { OVERVIEW_ZOOM, READABLE_ZOOM, fitZoom, layoutWorkflow, overviewViewport } from '@/canvas/graph/layout'
import { collapseOf, viewportCut } from '@/canvas/graph/overview'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { loadFixture, workflowDefinition } from '@/test/acceptance/canvasApp'

async function npqs() {
  const { workspace } = await loadFixture('workspace-tnsw-macros')
  const definition = workflowDefinition(workspace, 'tnsw', 'npqs-export-phytosanitary-reg')
  return { definition, graph: buildWorkflowGraph(definition), blocks: findBlocks(definition) }
}

describe('collapseOf', () => {
  it('draws only the outermost collapsed blocks, each by its entry', async () => {
    const { blocks } = await npqs()
    const child = blocks.find((b) => b.parent !== null)!
    const collapse = collapseOf(blocks, new Set([child.id, child.parent!]))
    expect(collapse.regions).toEqual([
      { split: blocks[child.parent!].entry, members: blocks[child.parent!].members, parent: null },
    ])
    expect(collapse.collapsed).toEqual(new Set([blocks[child.parent!].entry]))
  })
})

describe('viewportCut', () => {
  const canvas = { width: 1040, height: 800 }

  it('opens the 80-node macro as an overview that fits a 1440×900 window’s canvas at the overview zoom', async () => {
    expect(OVERVIEW_ZOOM).toBe(0.5)
    expect(OVERVIEW_ZOOM).toBeLessThan(READABLE_ZOOM)
    const { definition, graph, blocks } = await npqs()
    const cut = viewportCut(graph, blocks, canvas)
    const shown = visibleCount(blocks, new Set(cut), definition.nodes.length)
    expect(shown).toBeGreaterThanOrEqual(OVERVIEW_FLOOR)
    expect(shown).toBeLessThanOrEqual(VIEW_BUDGET)
    const layout = layoutWorkflow(graph, new Map(), collapseOf(blocks, new Set(cut)))
    expect(fitZoom(layout, canvas)).toBeGreaterThanOrEqual(OVERVIEW_ZOOM)
    const view = overviewViewport(layout, canvas)!
    expect(view.zoom).toBeGreaterThanOrEqual(OVERVIEW_ZOOM)
    expect(view.zoom).toBeLessThanOrEqual(1)
    expect(layout.bounds.minX * view.zoom + view.x).toBeGreaterThanOrEqual(0)
    expect(layout.bounds.maxX * view.zoom + view.x).toBeLessThanOrEqual(canvas.width)
  })

  it('keeps at least the floor of boxes in a canvas too small for that many to fit', async () => {
    const { definition, graph, blocks } = await npqs()
    const tiny = { width: 300, height: 200 }
    const shown = visibleCount(blocks, new Set(viewportCut(graph, blocks, tiny)), definition.nodes.length)
    expect(shown).toBeGreaterThanOrEqual(OVERVIEW_FLOOR)
    expect(shown).toBeLessThanOrEqual(VIEW_BUDGET)
  })

  it('shows fewer boxes in a small canvas and more in a large one', async () => {
    const { definition, graph, blocks } = await npqs()
    const shown = (size: { width: number; height: number }) =>
      visibleCount(blocks, new Set(viewportCut(graph, blocks, size)), definition.nodes.length)
    expect(shown({ width: 2600, height: 1400 })).toBeGreaterThan(shown({ width: 700, height: 500 }))
  })

  it('collapses nothing in a workflow of at most the budget, even in a canvas it doesn’t fit', () => {
    const definition = {
      id: 'w',
      nodes: [
        { id: 'start', type: 'START' },
        { id: 'a', type: 'TASK' },
        { id: 'b', type: 'TASK' },
        { id: 'end', type: 'END' },
      ],
      edges: [
        { id: 'e0', source_id: 'start', target_id: 'a' },
        { id: 'e1', source_id: 'a', target_id: 'b' },
        { id: 'e2', source_id: 'b', target_id: 'end' },
      ],
    }
    expect(viewportCut(buildWorkflowGraph(definition), findBlocks(definition), { width: 100, height: 100 })).toEqual([])
  })
})

describe('overviewViewport', () => {
  it('starts a layout too wide for the overview zoom at the left edge, and is null without an area', async () => {
    const { graph } = await npqs()
    const plain = layoutWorkflow(graph)
    const view = overviewViewport(plain, { width: 600, height: 400 })!
    expect(view.zoom).toBe(OVERVIEW_ZOOM)
    expect(plain.bounds.minX * view.zoom + view.x).toBe(40)
    expect(overviewViewport(plain, { width: 0, height: 400 })).toBeNull()
  })
})
