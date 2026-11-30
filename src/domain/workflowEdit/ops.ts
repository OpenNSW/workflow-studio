import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from '@/domain/artifacts/types'
import { isJsonObject } from '@/domain/artifacts/parse'
import type { NodePosition } from '@/domain/editorMeta'
import { setMember } from '@/domain/json/parse'
import { EVALUATION_ORDER_GATEWAYS, type GatewayType, type NodeType } from '@/domain/workflowGateways'
import { builtInRegionName, findRegions } from '@/domain/workflowRegions'
import { checkEdgeId, checkNodeId, nextEdgeId, nextNodeId } from '@/domain/workflowEdit/ids'
import { sameRegionNames, type Centre, type EditSelection, type EditorState } from '@/domain/workflowEdit/state'

export interface EditRefusal {
  code:
    | 'empty_id'
    | 'duplicate_id'
    | 'empty_key'
    | 'duplicate_key'
    | 'index_key'
    | 'unknown_node'
    | 'not_a_string_map'
    | 'not_a_split'
    | 'no_such_element'
    | 'locked'
    | 'invalid_value'
    | 'regions_read_only'
  message: string
  field:
    | 'id'
    | 'name'
    | 'task_template_id'
    | 'condition'
    | 'input_mapping'
    | 'output_mapping'
    | 'edge_target'
    | 'order'
    | 'element'
    | 'region_name'
}

export type EditOutcome =
  { ok: true; state: EditorState; selection: EditSelection } | { ok: false; refusal: EditRefusal }

export interface NewNodeSpec {
  type: Extract<NodeType, 'START' | 'END' | 'TASK' | 'GATEWAY'>
  gatewayType?: Extract<GatewayType, 'EXCLUSIVE_SPLIT' | 'EXCLUSIVE_JOIN'>
  taskTemplateId?: string
}

export interface MappingRow {
  key: string
  value: string
}

export type MappingMember = 'input_mapping' | 'output_mapping'

const refuse = (code: EditRefusal['code'], field: EditRefusal['field'], message: string): EditOutcome => ({
  ok: false,
  refusal: { code, field, message },
})

const done = (state: EditorState, selection: EditSelection): EditOutcome => ({ ok: true, state, selection })

const nodeSelection = (index: number, id: string): EditSelection => ({ element: 'node', index, id })
const edgeSelection = (index: number, id: string): EditSelection => ({ element: 'edge', index, id })

const whole = (n: number): number => Math.round(n) + 0

const idOf = (entry: { id: unknown }): string => (typeof entry.id === 'string' ? entry.id : '')

/**
 * A copy of `entry` with `key` set to `value`, in place when the entry has it and appended when it doesn't; `undefined`
 * removes it. Every other member keeps its place. The same object when nothing changes.
 */
function withMember<T extends { [k: string]: unknown }>(entry: T, key: string, value: unknown): T {
  const has = Object.hasOwn(entry, key)
  if (value === undefined && !has) return entry
  if (has && Object.is(entry[key], value)) return entry
  const out: { [k: string]: unknown } = {}
  for (const k of Object.keys(entry)) {
    if (k === key) {
      if (value !== undefined) setMember(out, k, value)
    } else {
      setMember(out, k, entry[k])
    }
  }
  if (!has) setMember(out, key, value)
  return out as T
}

function withNodes(s: EditorState, nodes: WorkflowNode[]): WorkflowDefinition {
  return { ...s.definition, nodes }
}

function withEdges(s: EditorState, edges: WorkflowEdge[]): WorkflowDefinition {
  return { ...s.definition, edges }
}

function noSuchNode(): EditOutcome {
  return refuse('no_such_element', 'element', 'That node no longer exists')
}

function noSuchEdge(): EditOutcome {
  return refuse('no_such_element', 'element', 'That edge no longer exists')
}

/** Appends a node of the given type, centred at `centre`; the selection is the new node. */
export function addNode(s: EditorState, spec: NewNodeSpec, centre: Centre): EditOutcome {
  const id = nextNodeId(s.definition, spec.type)
  const node: WorkflowNode = { id, type: spec.type }
  if (spec.gatewayType !== undefined) node.gateway_type = spec.gatewayType
  if (spec.taskTemplateId !== undefined) node.task_template_id = spec.taskTemplateId
  const positions = new Map(s.positions)
  positions.set(id, { x: whole(centre.x), y: whole(centre.y) })
  const nodes = [...s.definition.nodes, node]
  return done({ ...s, definition: withNodes(s, nodes), positions }, nodeSelection(nodes.length - 1, id))
}

/**
 * Removes a node. When no other node has its id, the edges that name it and its position go too; a repeated id leaves
 * both to the node that keeps it. A `gateway_node_id` that named the node stays.
 */
export function deleteNode(s: EditorState, index: number): EditOutcome {
  const node = s.definition.nodes[index]
  if (node === undefined) return noSuchNode()
  const id = idOf(node)
  const nodes = s.definition.nodes.filter((_, i) => i !== index)
  if (nodes.some((n) => idOf(n) === id)) return done({ ...s, definition: withNodes(s, nodes) }, null)
  const edges = s.definition.edges.filter((e) => e.source_id !== id && e.target_id !== id)
  const positions = new Map(s.positions)
  positions.delete(id)
  const regionNames = withoutKey(s.regionNames, id)
  const regionExtras = withoutKey(s.regionExtras, id)
  return done({ ...s, definition: { ...s.definition, nodes, edges }, positions, regionNames, regionExtras }, null)
}

/** Appends an edge from the node at `sourceIndex` to the node with id `targetId`; the selection is the new edge. */
export function connect(s: EditorState, sourceIndex: number, targetId: string): EditOutcome {
  const source = s.definition.nodes[sourceIndex]
  if (source === undefined) return noSuchNode()
  const sourceId = idOf(source)
  if (sourceId === '') return refuse('unknown_node', 'edge_target', 'Give the node an id before connecting it')
  if (!s.definition.nodes.some((n) => idOf(n) === targetId && targetId !== '')) {
    return refuse(
      'unknown_node',
      'edge_target',
      targetId === '' ? 'Name the node to connect to' : `There is no node "${targetId}"`,
    )
  }
  const id = nextEdgeId(s.definition)
  const edges = [...s.definition.edges, { id, source_id: sourceId, target_id: targetId }]
  return done({ ...s, definition: withEdges(s, edges) }, edgeSelection(edges.length - 1, id))
}

export function deleteEdge(s: EditorState, index: number): EditOutcome {
  if (s.definition.edges[index] === undefined) return noSuchEdge()
  return done(
    {
      ...s,
      definition: withEdges(
        s,
        s.definition.edges.filter((_, i) => i !== index),
      ),
    },
    null,
  )
}

function renamePosition(positions: ReadonlyMap<string, NodePosition>, from: string, to: string) {
  const entry = positions.get(from)
  if (entry === undefined) return positions
  const out = new Map<string, NodePosition>()
  // A stale entry already under the new id must not take the renamed node's place.
  for (const [id, p] of positions) if (id === from || id !== to) out.set(id === from ? to : id, p)
  return out
}

/** `map` without `key`; the same map when it has none. */
function withoutKey<V>(map: ReadonlyMap<string, V> | undefined, key: string): ReadonlyMap<string, V> | undefined {
  if (map === undefined || !map.has(key)) return map
  const out = new Map(map)
  out.delete(key)
  return out
}

/** `map` with the entry under `from` moved to `to`; the same map when it has none. */
function renameRegionKey<V>(
  map: ReadonlyMap<string, V> | undefined,
  from: string,
  to: string,
): ReadonlyMap<string, V> | undefined {
  const entry = map?.get(from)
  if (map === undefined || entry === undefined) return map
  const out = new Map<string, V>()
  // A stale entry already under the new id must not take the renamed split's place.
  for (const [split, value] of map) if (split === from || split !== to) out.set(split === from ? to : split, value)
  return out
}

/**
 * Gives the node a new id. The first node with an id is the one edges resolve to, so renaming it also renames the ends of
 * the edges that name it, its position and any join's `gateway_node_id`; a later node with a repeated id is renamed alone.
 */
export function renameNode(s: EditorState, index: number, id: string): EditOutcome {
  const node = s.definition.nodes[index]
  if (node === undefined) return noSuchNode()
  const problem = checkNodeId(s.definition, id, index)
  if (problem !== null) return refuse(problem.code, 'id', problem.message)
  const old = idOf(node)
  if (old === id) return done(s, nodeSelection(index, id))
  const cascade = old !== '' && s.definition.nodes.findIndex((n) => idOf(n) === old) === index
  const nodes = s.definition.nodes.map((n, i) => {
    let next = i === index ? withMember(n, 'id', id) : n
    if (cascade) {
      for (const block of ['batch_join', 'parallel_join']) {
        const value = next[block]
        if (isJsonObject(value) && value.gateway_node_id === old) {
          next = withMember(next, block, withMember(value, 'gateway_node_id', id))
        }
      }
    }
    return next
  })
  let edges = s.definition.edges
  let positions = s.positions
  let regionNames = s.regionNames
  let regionExtras = s.regionExtras
  if (cascade) {
    edges = edges.map((e) => {
      let next = e
      if (e.source_id === old) next = withMember(next, 'source_id', id)
      if (e.target_id === old) next = withMember(next, 'target_id', id)
      return next
    })
    positions = renamePosition(s.positions, old, id)
    regionNames = renameRegionKey(regionNames, old, id)
    regionExtras = renameRegionKey(regionExtras, old, id)
  }
  return done(
    { ...s, definition: { ...s.definition, nodes, edges }, positions, regionNames, regionExtras },
    nodeSelection(index, id),
  )
}

export function renameEdge(s: EditorState, index: number, id: string): EditOutcome {
  const edge = s.definition.edges[index]
  if (edge === undefined) return noSuchEdge()
  const problem = checkEdgeId(s.definition, id, index)
  if (problem !== null) return refuse(problem.code, 'id', problem.message)
  const edges = s.definition.edges.map((e, i) => (i === index ? withMember(e, 'id', id) : e))
  return done({ ...s, definition: withEdges(s, edges) }, edgeSelection(index, id))
}

/**
 * The value to write for a text member: the text, or `undefined` (remove the member) for `""` when the member holds
 * text. A member that holds something else, or nothing, is left as it is by an empty text.
 */
function textValue(entry: { [k: string]: unknown }, key: string, text: string): string | undefined {
  if (text !== '') return text
  return typeof entry[key] === 'string' ? undefined : (entry[key] as undefined)
}

/** Sets a node's `name` or `task_template_id`; `""` removes it. */
export function setNodeText(
  s: EditorState,
  index: number,
  member: 'name' | 'task_template_id',
  text: string,
): EditOutcome {
  const node = s.definition.nodes[index]
  if (node === undefined) return noSuchNode()
  const next = withMember(node, member, textValue(node, member, text))
  const selection = nodeSelection(index, idOf(node))
  if (next === node) return done(s, selection)
  const nodes = s.definition.nodes.map((n, i) => (i === index ? next : n))
  return done({ ...s, definition: withNodes(s, nodes) }, selection)
}

/** A mapping's rows in order, or why it can't be edited as rows. A missing member has no rows. */
export function mappingRows(node: WorkflowNode, member: MappingMember): MappingRow[] | { notEditable: string } {
  if (!Object.hasOwn(node, member)) return []
  const value = node[member]
  if (!isJsonObject(value)) return { notEditable: 'the mapping must be an object of strings' }
  const rows: MappingRow[] = []
  for (const key of Object.keys(value)) {
    const entry = value[key]
    if (typeof entry !== 'string') return { notEditable: 'values must be strings' }
    rows.push({ key, value: entry })
  }
  return rows
}

/** Rebuilds a node's mapping in row order, keys exactly as typed. */
export function setMapping(
  s: EditorState,
  index: number,
  member: MappingMember,
  rows: readonly MappingRow[],
): EditOutcome {
  const node = s.definition.nodes[index]
  if (node === undefined) return noSuchNode()
  const seen = new Set<string>()
  for (const row of rows) {
    if (row.key === '') return refuse('empty_key', member, 'A mapping key can’t be empty')
    if (/^\d+$/.test(row.key)) {
      return refuse('index_key', member, `The key "${row.key}" is all digits, so JSON would move it first`)
    }
    if (seen.has(row.key)) return refuse('duplicate_key', member, `The key "${row.key}" is used twice`)
    seen.add(row.key)
  }
  const current = mappingRows(node, member)
  const selection = nodeSelection(index, idOf(node))
  if ('notEditable' in current) {
    return refuse('not_a_string_map', member, `This mapping can’t be edited here: ${current.notEditable}`)
  }
  if (rows.length === 0 && !Object.hasOwn(node, member)) return done(s, selection)
  if (current.length === rows.length && current.every((r, i) => r.key === rows[i].key && r.value === rows[i].value)) {
    return done(s, selection)
  }
  const mapping: { [k: string]: string } = {}
  for (const row of rows) setMember(mapping, row.key, row.value)
  const next = withMember(node, member, mapping)
  const nodes = s.definition.nodes.map((n, i) => (i === index ? next : n))
  return done({ ...s, definition: withNodes(s, nodes) }, selection)
}

/** Sets an edge's `condition`; `""` removes it. */
export function setEdgeCondition(s: EditorState, index: number, text: string): EditOutcome {
  const edge = s.definition.edges[index]
  if (edge === undefined) return noSuchEdge()
  const next = withMember(edge, 'condition', textValue(edge, 'condition', text))
  const selection = edgeSelection(index, idOf(edge))
  if (next === edge) return done(s, selection)
  const edges = s.definition.edges.map((e, i) => (i === index ? next : e))
  return done({ ...s, definition: withEdges(s, edges) }, selection)
}

/**
 * Swaps an edge with its neighbour among the out-edges of one split gateway, so each keeps an array slot the source's
 * out-edges already held and no other edge moves. Core tries a split's out-edges in `edges` order. At either end of the
 * out-edges nothing changes.
 */
export function moveOutEdge(s: EditorState, index: number, direction: -1 | 1): EditOutcome {
  const edge = s.definition.edges[index]
  if (edge === undefined) return noSuchEdge()
  const source = s.definition.nodes.find((n) => n.id === edge.source_id)
  const gateway = source?.type === 'GATEWAY' && typeof source.gateway_type === 'string' ? source.gateway_type : null
  if (gateway === null || !EVALUATION_ORDER_GATEWAYS.includes(gateway)) {
    return refuse('not_a_split', 'order', 'Only the out-edges of a split gateway have an evaluation order')
  }
  const slots = s.definition.edges.flatMap((e, i) => (e.source_id === edge.source_id ? [i] : []))
  const at = slots.indexOf(index)
  const to = at + direction
  if (to < 0 || to >= slots.length) return done(s, edgeSelection(index, idOf(edge)))
  const edges = [...s.definition.edges]
  edges[slots[at]] = s.definition.edges[slots[to]]
  edges[slots[to]] = edge
  return done({ ...s, definition: withEdges(s, edges) }, edgeSelection(slots[to], idOf(edge)))
}

/** Sets the workflow's `name`; `""` removes it. */
export function setWorkflowName(s: EditorState, text: string): EditOutcome {
  const next = withMember(s.definition, 'name', textValue(s.definition, 'name', text))
  return done(next === s.definition ? s : { ...s, definition: next }, null)
}

/**
 * Moves a node's centre, rounded to whole pixels, keeping the position's other members. A node with no id has no
 * position to move, because a layout names nodes by id.
 */
export function moveNode(s: EditorState, index: number, centre: Centre): EditOutcome {
  const node = s.definition.nodes[index]
  if (node === undefined) return noSuchNode()
  const id = idOf(node)
  const selection = nodeSelection(index, id)
  const x = whole(centre.x)
  const y = whole(centre.y)
  const at = s.positions.get(id)
  if (id === '' || (at !== undefined && at.x === x && at.y === y)) return done(s, selection)
  const positions = new Map(s.positions)
  positions.set(id, { ...at, x, y })
  return done({ ...s, positions }, selection)
}

/**
 * Names the region that starts at the split gateway at `splitIndex`. A name equal to the region's default, after
 * trimming, removes the stored name; the entry's other members stay. Refuses a node that doesn't start a closed region,
 * and refuses with `regions_read_only` while the state's `regionsReadOnly` is set.
 */
export function renameRegion(s: EditorState, splitIndex: number, name: string): EditOutcome {
  if (s.regionsReadOnly === true) {
    return refuse(
      'regions_read_only',
      'region_name',
      'Region names are read-only: the layout file’s regions isn’t a list',
    )
  }
  const node = s.definition.nodes[splitIndex]
  const region = node === undefined ? undefined : findRegions(s.definition).find((r) => r.split === splitIndex)
  if (node === undefined || region === undefined) {
    return refuse('invalid_value', 'region_name', 'This node doesn’t start a region')
  }
  const id = idOf(node)
  const text = name.trim()
  const names = new Map(s.regionNames ?? [])
  if (text === '' || text === builtInRegionName(splitIndex, s.definition)) names.delete(id)
  else names.set(id, text)
  const selection = nodeSelection(splitIndex, id)
  if (sameRegionNames(names, s.regionNames)) return done(s, selection)
  return done({ ...s, regionNames: names }, selection)
}
