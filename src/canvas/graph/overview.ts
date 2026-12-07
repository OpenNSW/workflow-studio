import { fittingCut, outermostCollapsed, type WorkflowBlock } from '@/domain/workflowBlocks'
import { OVERVIEW_ZOOM, fitZoom, layoutWorkflow, type Collapse, type Size } from '@/canvas/graph/layout'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'

/** What the layout needs to draw the outermost of the `collapsed` blocks as boxes. */
export function collapseOf(blocks: readonly WorkflowBlock[], collapsed: ReadonlySet<number>): Collapse {
  const outer = outermostCollapsed(blocks, collapsed)
  return {
    regions: outer.map((b) => ({ split: b.entry, members: b.members, parent: null })),
    collapsed: new Set(outer.map((b) => b.entry)),
  }
}

/**
 * The blocks a workflow opens collapsed in a canvas of `viewport`: as few as let the laid-out view fit the canvas at
 * `OVERVIEW_ZOOM` (see `fittingCut`); none when the whole workflow fits or has at most `VIEW_BUDGET` nodes. Each candidate view is laid out for real, so
 * the fit counts edge labels and routes as the canvas draws them.
 */
export function viewportCut(graph: WorkflowGraph, blocks: readonly WorkflowBlock[], viewport: Size): number[] {
  const fits = (cut: readonly number[]): boolean => {
    const layout =
      cut.length === 0 ? layoutWorkflow(graph) : layoutWorkflow(graph, new Map(), collapseOf(blocks, new Set(cut)))
    return fitZoom(layout, viewport) >= OVERVIEW_ZOOM
  }
  return fittingCut(blocks, graph.nodes.length, fits)
}
