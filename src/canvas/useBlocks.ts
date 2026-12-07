import { useMemo, useState } from 'react'
import { useBlockView } from '@/app/collapsedRegions'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import {
  expandOneLevel,
  findBlocks,
  outermostCollapsed,
  overviewCut,
  revealNode,
  type WorkflowBlock,
} from '@/domain/workflowBlocks'
import type { RegionLabel } from '@/canvas/canvasModel'
import { blockLabel, type BlockLabel } from '@/canvas/graph/blockLabels'
import type { Collapse, Size } from '@/canvas/graph/layout'
import { collapseOf, viewportCut } from '@/canvas/graph/overview'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'
import type { NodeRegion } from '@/canvas/NodeDetails'

export interface BlocksView {
  blocks: readonly WorkflowBlock[]
  /** What the layout needs to draw the outermost collapsed blocks as boxes. */
  collapse: Collapse
  /** What each paired region and each drawn box says, by its entry's file index; a drawn box wins. */
  labels: ReadonlyMap<number, RegionLabel>
  /** The ids of the collapsed blocks. */
  collapsed: ReadonlySet<number>
  labelOf: (block: WorkflowBlock) => BlockLabel
  /**
   * The block the inspector offers for a node: the box it is drawn in, else the paired region it starts, else the
   * smallest block it starts; null when there is none.
   */
  blockAt: (nodeIndex: number) => WorkflowBlock | null
  /** Collapses an open block, or opens a collapsed one a level (see `expandOneLevel`). */
  toggle: (block: number) => void
  /** Collapses every paired region. */
  collapseRegions: () => void
  expandAll: () => void
  /**
   * Goes back to the view the canvas picks for the workflow in the canvas's present size, forgetting the viewer's
   * choice. Returns the nodes the overview hides.
   */
  overview: () => readonly number[]
  /** True while the viewer hasn't chosen a view, so the canvas's overview shows. */
  atOverview: boolean
  /** True when the overview picked at open collapses something. */
  hasOverview: boolean
  /** The nodes of every paired region. */
  regionMembers: readonly number[]
  /** Opens every collapsed block that holds the node, a level at a time, so the node is drawn. */
  reveal: (nodeIndex: number) => void
}

/**
 * The blocks of a workflow and which of them this viewer has collapsed. Until the viewer chooses, the collapsed blocks
 * are the overview the canvas picked when the workflow opened: the fewest that let it fit `viewport`, the canvas's size,
 * at the readable zoom (see `viewportCut`), or, until that size is known, `overviewCut`'s. A choice is kept in browser
 * storage by workspace root and workflow path, by block key, and never written to a file. A stored key that is no longer
 * a block is ignored.
 */
export function useBlocks(
  graph: WorkflowGraph,
  definition: WorkflowDefinition,
  root: string,
  workflowPath: string,
  titles: ReadonlyMap<number, string>,
  names: ReadonlyMap<string, string> | undefined,
  viewport: Size | null = null,
): BlocksView {
  const [stored, store] = useBlockView(root, workflowPath)
  const blocks = useMemo(() => findBlocks(definition), [definition])
  const pickOverview = (): ReadonlySet<string> => {
    const cut = viewport === null ? overviewCut(blocks, definition.nodes.length) : viewportCut(graph, blocks, viewport)
    return new Set(cut.map((i) => blocks[i].key))
  }
  // The overview is picked once per workflow opened, and again once the canvas's size is known, so neither an edit nor
  // a resize folds the view up under the author.
  const viewKey = `${root}\u0000${workflowPath}`
  const [opened, setOpened] = useState(() => ({ key: viewKey, sized: viewport !== null, keys: pickOverview() }))
  if (opened.key !== viewKey || (!opened.sized && viewport !== null)) {
    setOpened({ key: viewKey, sized: viewport !== null, keys: pickOverview() })
  }
  const keys = stored ?? (opened.key === viewKey ? opened.keys : pickOverview())

  const collapsed = useMemo(() => new Set(blocks.filter((b) => keys.has(b.key)).map((b) => b.id)), [blocks, keys])
  const outer = useMemo(() => outermostCollapsed(blocks, collapsed), [blocks, collapsed])
  const collapse = useMemo<Collapse>(() => collapseOf(blocks, collapsed), [blocks, collapsed])
  const labelOf = (block: WorkflowBlock): BlockLabel => blockLabel(block, definition, titles, names)
  const labels = useMemo(() => {
    const map = new Map<number, RegionLabel>()
    for (const b of [...blocks.filter((x) => x.region !== null), ...outer]) {
      map.set(b.entry, blockLabel(b, definition, titles, names))
    }
    return map
  }, [blocks, outer, definition, titles, names])

  const write = (ids: Iterable<number>) => store(new Set([...ids].map((i) => blocks[i].key)))
  return {
    blocks,
    collapse,
    labels,
    collapsed,
    labelOf,
    blockAt: (nodeIndex) => {
      const box = outer.find((b) => b.members.includes(nodeIndex))
      if (box !== undefined) return box
      const starts = blocks.filter((b) => b.entry === nodeIndex)
      return starts.find((b) => b.region !== null) ?? starts[0] ?? null
    },
    toggle: (block) => {
      if (collapsed.has(block)) write(expandOneLevel(blocks, collapsed, block))
      else write([...collapsed, block])
    },
    collapseRegions: () => write(blocks.filter((b) => b.region !== null).map((b) => b.id)),
    expandAll: () => write([]),
    overview: () => {
      const picked = pickOverview()
      setOpened({ key: viewKey, sized: viewport !== null, keys: picked })
      store(null)
      return blocks.filter((b) => picked.has(b.key)).flatMap((b) => b.members)
    },
    atOverview: stored === null,
    hasOverview: opened.keys.size > 0,
    regionMembers: blocks.filter((b) => b.region !== null).flatMap((b) => b.members),
    reveal: (nodeIndex) => write(revealNode(blocks, collapsed, nodeIndex)),
  }
}

/** What the inspector shows for the block `view.blockAt` gives for a node; null when there is none. */
export function blockPanel(
  view: Pick<BlocksView, 'blockAt' | 'labelOf' | 'collapsed'>,
  nodeIndex: number,
  titles: ReadonlyMap<number, string>,
  onToggle: (block: number) => void,
): NodeRegion | null {
  const block = view.blockAt(nodeIndex)
  if (block === null) return null
  const label = view.labelOf(block)
  return {
    name: label.name,
    tasks: label.tasks,
    gateways: label.gateways,
    kind: label.kind,
    decision: label.decision,
    collapsed: view.collapsed.has(block.id),
    onToggle: () => onToggle(block.id),
    inside: block.members.filter((m) => m !== block.entry).map((m) => titles.get(m) ?? String(m)),
    starts: block.entry === nodeIndex,
  }
}
