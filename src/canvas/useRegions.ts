import { useCallback, useMemo } from 'react'
import { useCollapsedRegions } from '@/app/collapsedRegions'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { regionName, findRegions, type WorkflowRegion } from '@/domain/workflowRegions'
import type { RegionLabel } from '@/canvas/canvasModel'
import type { Collapse } from '@/canvas/graph/layout'

export interface RegionsView {
  regions: readonly WorkflowRegion[]
  /** What the layout needs to draw collapsed regions as boxes. */
  collapse: Collapse
  /** The name and counts of every region, by the split's file index. */
  labels: ReadonlyMap<number, RegionLabel>
  /** The split indices of the regions that are collapsed. */
  collapsed: ReadonlySet<number>
  toggle: (split: number) => void
  collapseAll: () => void
  expandAll: () => void
  /** Expands every collapsed region that holds the node, so the node is drawn. */
  reveal: (nodeIndex: number) => void
}

/**
 * The regions of a workflow and which of them this viewer has collapsed. The collapsed set is kept in browser storage by
 * workspace root and workflow path; it is never written to a file. A stored id that is no longer a region is ignored.
 */
export function useRegions(
  definition: WorkflowDefinition,
  root: string,
  workflowPath: string,
  names: ReadonlyMap<string, string> | undefined,
): RegionsView {
  const [stored, store] = useCollapsedRegions(root, workflowPath)
  const regions = useMemo(() => findRegions(definition), [definition])
  const idOf = useCallback((split: number): string => definition.nodes[split]?.id ?? '', [definition])
  const collapsed = useMemo(
    () => new Set(regions.filter((r) => stored.has(idOf(r.split))).map((r) => r.split)),
    [regions, stored, idOf],
  )
  const collapse = useMemo<Collapse>(() => ({ regions, collapsed }), [regions, collapsed])
  const labels = useMemo(
    () =>
      new Map(
        regions.map((r): [number, RegionLabel] => [
          r.split,
          { name: regionName(r, definition, names), tasks: r.tasks, gateways: r.gateways },
        ]),
      ),
    [regions, definition, names],
  )
  const write = (splits: Iterable<number>) => store(new Set([...splits].map(idOf)))
  return {
    regions,
    collapse,
    labels,
    collapsed,
    toggle: (split) => {
      const next = new Set(collapsed)
      if (!next.delete(split)) next.add(split)
      write(next)
    },
    collapseAll: () => write(regions.map((r) => r.split)),
    expandAll: () => write([]),
    reveal: (nodeIndex) =>
      write([...collapsed].filter((split) => !regions.find((r) => r.split === split)?.members.includes(nodeIndex))),
  }
}
