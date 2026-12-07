import { describe, expect, it } from 'vitest'
import { OVERVIEW_FLOOR, VIEW_BUDGET, findBlocks, visibleCount } from '@/domain/workflowBlocks'
import { READABLE_ZOOM, fitZoom, layoutWorkflow } from '@/canvas/graph/layout'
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

  it('opens the 80-node macro as an overview that fits a large canvas at the readable zoom', async () => {
    const { definition, graph, blocks } = await npqs()
    const roomy = { width: 2600, height: 1400 }
    const cut = viewportCut(graph, blocks, roomy)
    const shown = visibleCount(blocks, new Set(cut), definition.nodes.length)
    expect(shown).toBeGreaterThanOrEqual(OVERVIEW_FLOOR)
    expect(shown).toBeLessThanOrEqual(VIEW_BUDGET)
    const layout = layoutWorkflow(graph, new Map(), collapseOf(blocks, new Set(cut)))
    expect(fitZoom(layout, roomy)).toBeGreaterThanOrEqual(READABLE_ZOOM)
  })

  it('keeps at least the floor of boxes in a canvas too small for that many to fit', async () => {
    const { definition, graph, blocks } = await npqs()
    const shown = visibleCount(blocks, new Set(viewportCut(graph, blocks, canvas)), definition.nodes.length)
    expect(shown).toBeGreaterThanOrEqual(OVERVIEW_FLOOR)
    expect(shown).toBeLessThanOrEqual(VIEW_BUDGET)
  })

  it('shows fewer boxes in a small canvas and more in a large one', async () => {
    const { definition, graph, blocks } = await npqs()
    const shown = (size: { width: number; height: number }) =>
      visibleCount(blocks, new Set(viewportCut(graph, blocks, size)), definition.nodes.length)
    expect(shown({ width: 2600, height: 1400 })).toBeGreaterThan(shown({ width: 700, height: 500 }))
  })

  it('collapses nothing in a workflow that fits as it is', () => {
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
    expect(viewportCut(buildWorkflowGraph(definition), findBlocks(definition), canvas)).toEqual([])
  })
})
