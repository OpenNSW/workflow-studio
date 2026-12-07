import { MarkerType, Position, type Edge, type Node } from '@xyflow/react'
import { edgeAccessibleName, nodeAccessibleName } from '@/canvas/graph/format'
import { mergedLabel, type EdgeRoute, type WorkflowLayout } from '@/canvas/graph/layout'
import type { CanvasMarker } from '@/canvas/graph/markers'
import { rollUpMarkers } from '@/canvas/graph/markers'
import type { PathHighlight } from '@/canvas/graph/paths'
import { displayKey, selectionKey, type CanvasSelection, type Chosen, type ElementKey } from '@/canvas/graph/selection'
import type { NodeKind, WorkflowGraph } from '@/canvas/graph/workflowGraph'

export type PathMark = 'on' | 'off' | null

export interface WorkflowNodeData extends Record<string, unknown> {
  kind: NodeKind
  /** What the node is called: its title. */
  label: string
  /** The gateway type, the task template id, or the unknown type; null when there is none. */
  detail: string | null
  /** The problems at or behind this node; null when there are none. */
  marker: CanvasMarker | null
}

/** The stand-in for a node that a dangling edge names and the workflow doesn't have. */
export interface GhostNodeData extends Record<string, unknown> {
  missingId: string
  /** The side facing the node the edge reaches. */
  facing: 'left' | 'right'
}

export interface WorkflowEdgeData extends Record<string, unknown> {
  route: EdgeRoute
  order: number | null
  /** How many out-edges the source has, for the order badge's tooltip. */
  orderOf: number
  condition: string | null
  /** The tooltip of an edge with no condition: `source → target`. */
  title: string
  /** The problems at this edge; null when there are none. */
  marker: CanvasMarker | null
  /** True for an edge whose other end names no node: drawn dashed, in the error colour. */
  dangling: boolean
  /** Whether the edge is on the paths through the selection; null when nothing is selected. */
  path: PathMark
  /** How bright the edge is drawn when it is off the paths. */
  dimmed: number
  /** How many edges this one is drawn for: more than 1 for edges into or out of a box drawn as one. */
  stands: number
}

/** A collapsed region or block drawn as one box. */
export interface RegionNodeData extends Record<string, unknown> {
  name: string
  tasks: number
  gateways: number
  /** A paired split/join region, or any other block. */
  kind: 'region' | 'block'
  /** How many members there are besides the entry; null when the box doesn't say. */
  more: number | null
  /** What the entry gateway decides on; null when it isn't one decision. */
  decision: string | null
  /** The problems inside the region; null when there are none. */
  marker: CanvasMarker | null
}

/** What a region's or block's box says about it. */
export interface RegionLabel {
  name: string
  tasks: number
  gateways: number
  /** A paired split/join region (the default), or any other block. */
  kind?: 'region' | 'block'
  /** How many members there are besides the entry. */
  more?: number
  /** What the entry gateway decides on, as `by <variable>: <value> | <value>`. */
  decision?: string | null
}

export type WorkflowFlowNode = Node<WorkflowNodeData, 'workflow'>
export type RegionFlowNode = Node<RegionNodeData, 'region'>
export type GhostFlowNode = Node<GhostNodeData, 'ghost'>
export type WorkflowFlowEdge = Edge<WorkflowEdgeData, 'workflow'>

/** The colour of an edge's arrowhead. */
export const EDGE_COLOR = 'var(--gray-9)'

/** The colour of a dangling edge's arrowhead; the line itself uses the error token. */
export const ERROR_COLOR = 'var(--red-9)'

/** How bright a node or edge off the selected paths is drawn. */
export const DIMMED_OPACITY = 0.3

/** How bright a node or edge outside the selection's neighbourhood is drawn in focus mode. */
export const FOCUS_DIMMED_OPACITY = 0.12

/** A node's muted second line: a TASK's own id, which tells nodes with the same title apart; a gateway's type; else the template it names. */
function nodeDetail(
  kind: NodeKind,
  type: string,
  gatewayType: string | null,
  templateId: string | null,
  id: string,
): string | null {
  if (kind === 'unknown') return `unknown type ${type || '(none)'}`
  if (kind === 'GATEWAY') return gatewayType
  if (kind === 'TASK') return id === '' ? templateId : id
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
  /** The problem marker of each node, edge and region box, by element key. Hidden nodes' markers are on their region. */
  markers?: ReadonlyMap<ElementKey, CanvasMarker>
  /** How bright what is off `path` is drawn; `DIMMED_OPACITY` when not given. */
  dimmed?: number
}

/** The id of the hidden description of the marker on the element drawn as `key`. */
export const markerDescriptionId = (key: string): string => `problem-description-${key}`

/** The attributes that give an element with a marker its description and a severity hook. */
function markerAttributes(key: ElementKey, marker: CanvasMarker | null): Record<string, string> {
  return marker === null ? {} : { 'aria-describedby': markerDescriptionId(key), 'data-problem': marker.severity }
}

const mark = (on: boolean, path: PathHighlight | null | undefined): PathMark =>
  path === null || path === undefined ? null : on ? 'on' : 'off'

const dim = (m: PathMark, dimmed = DIMMED_OPACITY): { opacity: number } | undefined =>
  m === 'off' ? { opacity: dimmed } : undefined

/**
 * React Flow's nodes for a layout. A box's `x` and `y` are its centre, so each node is placed by its top-left corner.
 * A collapsed region is one node, `r<split>`, that edges end at but that can't be dragged, connected or deleted. Exactly one element
 * is in the tab order: `focus`.
 */
export function toFlowNodes(
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  { selection, focus, className, titles, regions, path, markers: given, dimmed }: FlowOptions,
): (WorkflowFlowNode | RegionFlowNode | GhostFlowNode)[] {
  const nodes: (WorkflowFlowNode | RegionFlowNode | GhostFlowNode)[] = []
  const markers = given === undefined ? undefined : rollUpMarkers(given, graph, layout)
  const focusKey = focus === null ? null : displayKey(focus, layout)
  const selectedKey = selection === null ? null : displayKey(selection, layout)
  for (const n of graph.nodes) {
    const box = layout.byIndex.get(n.index)
    if (!box) continue
    const key = selectionKey({ element: 'node', index: n.index, id: n.id })
    const marked = mark(path?.nodes.has(n.index) ?? false, path)
    const marker = markers?.get(key) ?? null
    const attributes: Record<string, string | number> = {
      tabIndex: focusKey === key ? 0 : -1,
      'data-x': box.x,
      'data-y': box.y,
      ...markerAttributes(key, marker),
    }
    if (marked !== null) attributes['data-path'] = marked
    nodes.push({
      id: key,
      type: 'workflow',
      className,
      style: dim(marked, dimmed),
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
        detail: nodeDetail(n.kind, n.type, n.gatewayType, n.taskTemplateId, n.id),
        marker,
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
    const name = label?.name ?? split.label
    const kind = label?.kind ?? 'region'
    const marked = mark(
      inside.some((index) => path?.nodes.has(index)),
      path,
    )
    const marker = markers?.get(key) ?? null
    const attributes: Record<string, string | number | boolean> = {
      tabIndex: focusKey === key ? 0 : -1,
      'data-region': split.id,
      'data-block': kind,
      'aria-expanded': false,
      ...markerAttributes(key, marker),
    }
    if (marked !== null) attributes['data-path'] = marked
    nodes.push({
      id: key,
      type: 'region',
      className,
      style: dim(marked, dimmed),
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
      ariaLabel: `${kind} ${name}`,
      selected: selectedKey === key,
      data: {
        name,
        tasks: label?.tasks ?? 0,
        gateways: label?.gateways ?? 0,
        kind,
        more: label?.more ?? null,
        decision: label?.decision ?? null,
        marker,
      },
      domAttributes: attributes,
    })
  }
  for (const ghost of layout.ghosts) {
    const ghostAttributes: Record<string, string | number> = { tabIndex: -1, 'data-missing-node': ghost.missingId }
    nodes.push({
      id: ghostKey(ghost.edgeIndex),
      type: 'ghost',
      className,
      position: { x: ghost.x - ghost.width / 2, y: ghost.y - ghost.height / 2 },
      width: ghost.width,
      height: ghost.height,
      draggable: false,
      connectable: false,
      selectable: false,
      deletable: false,
      handles: [
        { type: 'target', position: Position.Left, x: 0, y: ghost.height / 2, width: 1, height: 1 },
        { type: 'source', position: Position.Right, x: ghost.width - 1, y: ghost.height / 2, width: 1, height: 1 },
      ],
      ariaLabel: `missing node ${ghost.missingId}`,
      data: {
        missingId: ghost.missingId,
        facing: graph.danglingAt(ghost.edgeIndex)?.anchorEnd === 'source' ? 'left' : 'right',
      },
      domAttributes: ghostAttributes,
    })
  }
  return nodes
}

/** The React Flow id of the stand-in for the node a dangling edge names. */
export const ghostKey = (edgeIndex: number): string => `g${edgeIndex}`

/** The element an edge's end is drawn on: the node, or the box of the collapsed region that holds it. */
function endKey(layout: WorkflowLayout, node: Chosen): string {
  return displayKey(node, layout)
}

/** React Flow's edges for a layout; each is drawn along its route. An edge into a collapsed region ends at its box. */
export function toFlowEdges(
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  { selection, focus, className, path, markers, dimmed = DIMMED_OPACITY }: FlowOptions,
): WorkflowFlowEdge[] {
  const edges: WorkflowFlowEdge[] = []
  for (const e of graph.edges) {
    const route = layout.routes.get(e.index)
    const source = graph.nodeAt(e.source)
    const target = graph.nodeAt(e.target)
    if (!route || !source || !target) continue
    const key = selectionKey({ element: 'edge', index: e.index, id: e.id })
    const stands = layout.merged.get(e.index) ?? [e.index]
    const marked = mark(
      stands.some((i) => path?.edges.has(i)),
      path,
    )
    const marker = markers?.get(key) ?? null
    const attributes: Record<string, string | number> = {
      tabIndex: focus !== null && selectionKey(focus) === key ? 0 : -1,
      'data-source': source.id,
      'data-target': target.id,
      ...markerAttributes(key, marker),
    }
    if (stands.length > 1) attributes['data-merged'] = stands.length
    if (marked !== null) attributes['data-path'] = marked
    edges.push({
      id: key,
      source: endKey(layout, { element: 'node', index: e.source, id: source.id }),
      target: endKey(layout, { element: 'node', index: e.target, id: target.id }),
      type: 'workflow',
      className,
      ariaLabel: edgeAccessibleName(e),
      selected: selection?.element === 'edge' && stands.includes(selection.index),
      markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: EDGE_COLOR },
      data: {
        route,
        order: stands.length > 1 ? null : e.order,
        orderOf: e.outPosition.of,
        condition: stands.length > 1 ? mergedLabel(stands.length) : e.condition,
        title:
          stands.length > 1
            ? stands.map((i) => graph.edgeAt(i)?.id || '(no id)').join(', ')
            : `${source.id || '(no id)'} → ${target.id || '(no id)'}`,
        path: marked,
        dimmed,
        stands: stands.length,
        marker,
        dangling: false,
      },
      domAttributes: attributes,
    })
  }
  for (const d of graph.danglingEdges) {
    const route = layout.routes.get(d.index)
    const anchor = graph.nodeAt(d.anchor)
    if (!route || !anchor) continue
    const key = selectionKey({ element: 'edge', index: d.index, id: d.id })
    const marker = markers?.get(key) ?? null
    const anchorKey = endKey(layout, { element: 'node', index: d.anchor, id: anchor.id })
    const ghost = ghostKey(d.index)
    const attributes: Record<string, string | number> = {
      tabIndex: focus !== null && selectionKey(focus) === key ? 0 : -1,
      'data-dangling-end': d.anchorEnd === 'source' ? 'target' : 'source',
      'data-anchor': anchor.id,
      ...markerAttributes(key, marker),
    }
    const [source, target] = d.anchorEnd === 'source' ? [anchorKey, ghost] : [ghost, anchorKey]
    edges.push({
      id: key,
      source,
      target,
      type: 'workflow',
      className,
      ariaLabel: `edge ${d.id}`,
      selected: selection?.element === 'edge' && selection.index === d.index,
      markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: ERROR_COLOR },
      data: {
        route,
        order: null,
        orderOf: 1,
        condition: null,
        title: `${d.id || '(no id)'}: no node ${d.missingId}`,
        path: null,
        dimmed,
        stands: 1,
        marker,
        dangling: true,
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
