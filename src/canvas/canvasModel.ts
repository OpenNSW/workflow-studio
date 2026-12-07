import { MarkerType, Position, type Edge, type Node } from '@xyflow/react'
import { edgeAccessibleName, nodeAccessibleName } from '@/canvas/graph/format'
import type { EdgeRoute, WorkflowLayout } from '@/canvas/graph/layout'
import { selectionKey, type CanvasSelection } from '@/canvas/graph/selection'
import type { NodeKind, WorkflowGraph } from '@/canvas/graph/workflowGraph'

export interface WorkflowNodeData extends Record<string, unknown> {
  kind: NodeKind
  label: string
  /** The gateway type, the task template id, or the unknown type; null when there is none. */
  detail: string | null
}

export interface WorkflowEdgeData extends Record<string, unknown> {
  route: EdgeRoute
  order: number | null
  condition: string | null
  /** The tooltip: the full condition, or `source → target`. */
  title: string
}

export type WorkflowFlowNode = Node<WorkflowNodeData, 'workflow'>
export type WorkflowFlowEdge = Edge<WorkflowEdgeData, 'workflow'>

/** The colour of an edge's arrowhead. */
export const EDGE_COLOR = '#8b8d98'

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
}

/**
 * React Flow's nodes for a layout. A box's `x` and `y` are its centre, so each node is placed by its top-left corner.
 * Exactly one element is in the tab order: `focus`.
 */
export function toFlowNodes(
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  { selection, focus, className }: FlowOptions,
): WorkflowFlowNode[] {
  const nodes: WorkflowFlowNode[] = []
  for (const n of graph.nodes) {
    const box = layout.byIndex.get(n.index)
    if (!box) continue
    const key = selectionKey({ element: 'node', index: n.index, id: n.id })
    const attributes = {
      tabIndex: focus !== null && selectionKey(focus) === key ? 0 : -1,
      'data-x': box.x,
      'data-y': box.y,
    }
    nodes.push({
      id: key,
      type: 'workflow',
      className,
      position: { x: box.x - box.width / 2, y: box.y - box.height / 2 },
      width: box.width,
      height: box.height,
      handles: [
        { type: 'target', position: Position.Left, x: 0, y: box.height / 2, width: 1, height: 1 },
        { type: 'source', position: Position.Right, x: box.width - 1, y: box.height / 2, width: 1, height: 1 },
      ],
      ariaLabel: nodeAccessibleName(n),
      selected: selection?.element === 'node' && selection.index === n.index,
      data: { kind: n.kind, label: n.label, detail: nodeDetail(n.kind, n.type, n.gatewayType, n.taskTemplateId) },
      domAttributes: attributes,
    })
  }
  return nodes
}

/** React Flow's edges for a layout; each is drawn along its route. */
export function toFlowEdges(
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  { selection, focus, className }: FlowOptions,
): WorkflowFlowEdge[] {
  const edges: WorkflowFlowEdge[] = []
  for (const e of graph.edges) {
    const route = layout.routes.get(e.index)
    const source = graph.nodeAt(e.source)
    const target = graph.nodeAt(e.target)
    if (!route || !source || !target) continue
    const key = selectionKey({ element: 'edge', index: e.index, id: e.id })
    const attributes = {
      tabIndex: focus !== null && selectionKey(focus) === key ? 0 : -1,
      'data-source': source.id,
      'data-target': target.id,
    }
    edges.push({
      id: key,
      source: selectionKey({ element: 'node', index: e.source, id: source.id }),
      target: selectionKey({ element: 'node', index: e.target, id: target.id }),
      type: 'workflow',
      className,
      ariaLabel: edgeAccessibleName(e),
      selected: selection?.element === 'edge' && selection.index === e.index,
      markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: EDGE_COLOR },
      data: {
        route,
        order: e.order,
        condition: e.condition,
        title: e.condition ?? `${source.id || '(no id)'} → ${target.id || '(no id)'}`,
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
