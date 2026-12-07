import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from '@/domain/artifacts/types'

export type NodeKind = 'START' | 'END' | 'TASK' | 'GATEWAY' | 'SPLIT_TASK' | 'TIMER' | 'SIGNALING' | 'unknown'

const KNOWN_KINDS: readonly string[] = ['START', 'END', 'TASK', 'GATEWAY', 'SPLIT_TASK', 'TIMER', 'SIGNALING']

/** Gateways whose out-edges are tried in `edges` order. */
export const EVALUATION_ORDER_GATEWAYS: readonly string[] = ['EXCLUSIVE_SPLIT', 'BATCH_SPLIT']

/** Gateways whose branches run in parallel and merge in edge-id order. */
export const MERGE_ORDER_GATEWAYS: readonly string[] = ['PARALLEL_SPLIT']

export interface GraphNode {
  /** Position in the file's `nodes` array. */
  index: number
  id: string
  type: string
  kind: NodeKind
  /** The name when it is a non-empty string, else the id, else `(no id)`. */
  label: string
  gatewayType: string | null
  taskTemplateId: string | null
  /** The entry itself. */
  node: WorkflowNode
}

export interface GraphEdge {
  /** Position in the file's `edges` array. */
  index: number
  id: string
  /** Node indices. */
  source: number
  target: number
  condition: string | null
  /** 1-based position among the source's out-edges, set only when the source is an evaluation-order gateway. */
  order: number | null
  /** Rank among the source's out-edge ids in Go's `sort.Strings` order, set only when the source is a parallel split. */
  mergeOrder: { position: number; of: number } | null
  /** Position among every edge in the file with this `source_id`. */
  outPosition: { position: number; of: number }
  edge: WorkflowEdge
}

export type CantDraw =
  | { element: 'edge'; index: number; id: string; missing: { end: 'source' | 'target'; nodeId: string }[] }
  | { element: 'node'; index: number; id: string; firstIndex: number }

export interface WorkflowGraph {
  nodes: GraphNode[]
  edges: GraphEdge[]
  cantDraw: CantDraw[]
  /** The drawn node at this file index. */
  nodeAt(index: number): GraphNode | undefined
  /** The drawn edge at this file index. */
  edgeAt(index: number): GraphEdge | undefined
}

/** Orders strings by code point, which equals the UTF-8 byte order Go's `sort.Strings` uses. */
export function compareGoStrings(a: string, b: string): number {
  const x = Array.from(a, (c) => c.codePointAt(0) ?? 0)
  const y = Array.from(b, (c) => c.codePointAt(0) ?? 0)
  const shared = Math.min(x.length, y.length)
  for (let i = 0; i < shared; i++) {
    if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  }
  return x.length === y.length ? 0 : x.length < y.length ? -1 : 1
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function nodeKind(type: string): NodeKind {
  return KNOWN_KINDS.includes(type) ? (type as NodeKind) : 'unknown'
}

function toGraphNode(node: WorkflowNode, index: number): GraphNode {
  const id = text(node.id)
  const name = text(node.name)
  return {
    index,
    id,
    type: text(node.type),
    kind: nodeKind(text(node.type)),
    label: name !== '' ? name : id !== '' ? id : '(no id)',
    gatewayType: typeof node.gateway_type === 'string' ? node.gateway_type : null,
    taskTemplateId: typeof node.task_template_id === 'string' ? node.task_template_id : null,
    node,
  }
}

/**
 * The drawable form of a workflow: every node (the first of a repeated id), every edge whose ends both exist, and what
 * can't be drawn. An edge resolves to the first node with its id.
 */
export function buildWorkflowGraph(definition: WorkflowDefinition): WorkflowGraph {
  const nodes: GraphNode[] = []
  const cantDraw: CantDraw[] = []
  const firstByNodeId = new Map<string, GraphNode>()
  definition.nodes.forEach((entry, index) => {
    const node = toGraphNode(entry, index)
    const first = firstByNodeId.get(node.id)
    if (first) {
      cantDraw.push({ element: 'node', index, id: node.id, firstIndex: first.index })
      return
    }
    firstByNodeId.set(node.id, node)
    nodes.push(node)
  })

  const outEdges = new Map<string, { index: number; id: string }[]>()
  definition.edges.forEach((edge, index) => {
    const list = outEdges.get(text(edge.source_id)) ?? []
    list.push({ index, id: text(edge.id) })
    outEdges.set(text(edge.source_id), list)
  })

  const edges: GraphEdge[] = []
  definition.edges.forEach((edge, index) => {
    const sourceId = text(edge.source_id)
    const targetId = text(edge.target_id)
    const source = firstByNodeId.get(sourceId)
    const target = firstByNodeId.get(targetId)
    if (!source || !target) {
      const missing: { end: 'source' | 'target'; nodeId: string }[] = []
      if (!source) missing.push({ end: 'source', nodeId: sourceId })
      if (!target) missing.push({ end: 'target', nodeId: targetId })
      cantDraw.push({ element: 'edge', index, id: text(edge.id), missing })
      return
    }
    const siblings = outEdges.get(sourceId) ?? []
    const position = siblings.findIndex((s) => s.index === index) + 1
    const gateway = source.kind === 'GATEWAY' ? source.gatewayType : null
    const evaluated = gateway !== null && EVALUATION_ORDER_GATEWAYS.includes(gateway)
    let mergeOrder: GraphEdge['mergeOrder'] = null
    if (gateway !== null && MERGE_ORDER_GATEWAYS.includes(gateway)) {
      const ranked = [...siblings].sort((a, b) => compareGoStrings(a.id, b.id) || a.index - b.index)
      mergeOrder = { position: ranked.findIndex((s) => s.index === index) + 1, of: siblings.length }
    }
    edges.push({
      index,
      id: text(edge.id),
      source: source.index,
      target: target.index,
      condition: typeof edge.condition === 'string' && edge.condition !== '' ? edge.condition : null,
      order: evaluated ? position : null,
      mergeOrder,
      outPosition: { position, of: siblings.length },
      edge,
    })
  })

  const nodeByIndex = new Map(nodes.map((n) => [n.index, n]))
  const edgeByIndex = new Map(edges.map((e) => [e.index, e]))
  return {
    nodes,
    edges,
    cantDraw,
    nodeAt: (index) => nodeByIndex.get(index),
    edgeAt: (index) => edgeByIndex.get(index),
  }
}
