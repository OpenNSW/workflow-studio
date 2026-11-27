import { MarkerType, Position, type Edge, type Node } from '@xyflow/react'
import { edgeAccessibleName, nodeAccessibleName } from '@/canvas/graph/format'
import type { EdgeRoute, WorkflowLayout } from '@/canvas/graph/layout'
import type { PathHighlight } from '@/canvas/graph/paths'
import { displayKey, selectionKey, type CanvasSelection, type Chosen } from '@/canvas/graph/selection'
import type { NodeKind, WorkflowGraph } from '@/canvas/graph/workflowGraph'

export type PathMark = 'on' | 'off' | null

export interface WorkflowNodeData extends Record<string, unknown> {
  kind: NodeKind
  /** What the node is called: its title. */
  label: string
  /** The gateway type, the task template id, or the unknown type; null when there is none. */
  detail: string | null
}

export interface WorkflowEdgeData extends Record<string, unknown> {
  route: EdgeRoute
  order: number | null
  /** How many out-edges the source has, for the order badge's tooltip. */
  orderOf: number
  condition: string | null
  /** The tooltip of an edge with no condition: `source → target`. */
  title: string
  /** Whether the edge is on the paths through the selection; null when nothing is selected. */
  path: PathMark
}

/** A collapsed region drawn as one box. */
export interface RegionNodeData extends Record<string, unknown> {
  name: string
  tasks: number
  gateways: number
}

/** What a region's box says about it. */
export interface RegionLabel {
  name: string
  tasks: number
  gateways: number
}

export type WorkflowFlowNode = Node<WorkflowNodeData, 'workflow'>
export type RegionFlowNode = Node<RegionNodeData, 'region'>
export type WorkflowFlowEdge = Edge<WorkflowEdgeData, 'workflow'>

/** The colour of an edge's arrowhead. */
export const EDGE_COLOR = '#8b8d98'

/** How bright a node or edge off the selected paths is drawn. */
export const DIMMED_OPACITY = 0.3

function nodeDetail(
  kind: NodeKind,
  type: string,
  gatewayType: string | null,
  templateId: string | null,
): string | null {
  if (kind === 'unknown') return `unknown type ${type || '(none)'}`
  if (kind === 'GATEWAY') return gatewayType
  return templateId
}

export interface FlowOptions {
  selection: CanvasSelection
  /** The one element in the tab order. */
  focus: CanvasSelection
  /** Added to every node and edge. */
  className?: string
  /** What each node is called, by file index; a node with no entry shows its label. */
  titles?: ReadonlyMap<number, string>
  /** What the box of each collapsed region says, by the split's file index. */
  regions?: ReadonlyMap<number, RegionLabel>
  /** The paths through the selection: they stay bright and the rest dims. Null when nothing is selected. */
  path?: PathHighlight | null
}

const mark = (on: boolean, path: PathHighlight | null | undefined): PathMark =>
  path === null || path === undefined ? null : on ? 'on' : 'off'

const dim = (m: PathMark): { opacity: number } | undefined => (m === 'off' ? { opacity: DIMMED_OPACITY } : undefined)

/**
 * React Flow's nodes for a layout. A box's `x` and `y` are its centre, so each node is placed by its top-left corner.
 * A collapsed region is one node, `r<split>`, that edges end at but that can't be dragged, connected or deleted. Exactly one element
 * is in the tab order: `focus`.
 */
export function toFlowNodes(
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  { selection, focus, className, titles, regions, path }: FlowOptions,
): (WorkflowFlowNode | RegionFlowNode)[] {
  const nodes: (WorkflowFlowNode | RegionFlowNode)[] = []
  const focusKey = focus === null ? null : displayKey(focus, layout)
  const selectedKey = selection === null ? null : displayKey(selection, layout)
  for (const n of graph.nodes) {
    const box = layout.byIndex.get(n.index)
    if (!box) continue
    const key = selectionKey({ element: 'node', index: n.index, id: n.id })
    const marked = mark(path?.nodes.has(n.index) ?? false, path)
    const attributes: Record<string, string | number> = {
      tabIndex: focusKey === key ? 0 : -1,
      'data-x': box.x,
      'data-y': box.y,
    }
    if (marked !== null) attributes['data-path'] = marked
    nodes.push({
      id: key,
      type: 'workflow',
      className,
      style: dim(marked),
      position: { x: box.x - box.width / 2, y: box.y - box.height / 2 },
      width: box.width,
      height: box.height,
      handles: [
        { type: 'target', position: Position.Left, x: 0, y: box.height / 2, width: 1, height: 1 },
        { type: 'source', position: Position.Right, x: box.width - 1, y: box.height / 2, width: 1, height: 1 },
      ],
      ariaLabel: nodeAccessibleName(n),
      selected: selectedKey === key,
      data: {
        kind: n.kind,
        label: titles?.get(n.index) ?? n.label,
        detail: nodeDetail(n.kind, n.type, n.gatewayType, n.taskTemplateId),
      },
      domAttributes: attributes,
    })
  }
  for (const box of layout.regionBoxes) {
    const split = graph.nodeAt(box.split)
    const label = regions?.get(box.split)
    if (!split) continue
    const key = `r${box.split}` as const
    const inside = [...layout.regionOf].filter(([, owner]) => owner === box.split).map(([index]) => index)
    const marked = mark(
      inside.some((index) => path?.nodes.has(index)),
      path,
    )
    const attributes: Record<string, string | number | boolean> = {
      tabIndex: focusKey === key ? 0 : -1,
      'data-region': split.id,
      'aria-expanded': false,
    }
    if (marked !== null) attributes['data-path'] = marked
    nodes.push({
      id: key,
      type: 'region',
      className,
      style: dim(marked),
      position: { x: box.x - box.width / 2, y: box.y - box.height / 2 },
      width: box.width,
      height: box.height,
      draggable: false,
      connectable: false,
      deletable: false,
      handles: [
        { type: 'target', position: Position.Left, x: 0, y: box.height / 2, width: 1, height: 1 },
        { type: 'source', position: Position.Right, x: box.width - 1, y: box.height / 2, width: 1, height: 1 },
      ],
      ariaLabel: `region ${label?.name ?? split.label}`,
      selected: selectedKey === key,
      data: { name: label?.name ?? split.label, tasks: label?.tasks ?? 0, gateways: label?.gateways ?? 0 },
      domAttributes: attributes,
    })
  }
  return nodes
}

/** The element an edge's end is drawn on: the node, or the box of the collapsed region that holds it. */
function endKey(layout: WorkflowLayout, node: Chosen): string {
  return displayKey(node, layout)
}

/** React Flow's edges for a layout; each is drawn along its route. An edge into a collapsed region ends at its box. */
export function toFlowEdges(
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  { selection, focus, className, path }: FlowOptions,
): WorkflowFlowEdge[] {
  const edges: WorkflowFlowEdge[] = []
  for (const e of graph.edges) {
    const route = layout.routes.get(e.index)
    const source = graph.nodeAt(e.source)
    const target = graph.nodeAt(e.target)
    if (!route || !source || !target) continue
    const key = selectionKey({ element: 'edge', index: e.index, id: e.id })
    const marked = mark(path?.edges.has(e.index) ?? false, path)
    const attributes: Record<string, string | number> = {
      tabIndex: focus !== null && selectionKey(focus) === key ? 0 : -1,
      'data-source': source.id,
      'data-target': target.id,
    }
    if (marked !== null) attributes['data-path'] = marked
    edges.push({
      id: key,
      source: endKey(layout, { element: 'node', index: e.source, id: source.id }),
      target: endKey(layout, { element: 'node', index: e.target, id: target.id }),
      type: 'workflow',
      className,
      ariaLabel: edgeAccessibleName(e),
      selected: selection?.element === 'edge' && selection.index === e.index,
      markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: EDGE_COLOR },
      data: {
        route,
        order: e.order,
        orderOf: e.outPosition.of,
        condition: e.condition,
        title: `${source.id || '(no id)'} → ${target.id || '(no id)'}`,
        path: marked,
      },
      domAttributes: attributes,
    })
  }
  return edges
}

/** The React Flow colour mode for a Radix appearance; `inherit` follows a `dark` class on the page root. */
export function canvasColorMode(appearance: 'light' | 'dark' | 'inherit', rootIsDark: boolean): 'light' | 'dark' {
  return appearance === 'dark' || (appearance === 'inherit' && rootIsDark) ? 'dark' : 'light'
}
