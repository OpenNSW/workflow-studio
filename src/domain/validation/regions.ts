import { isJsonObject } from '@/domain/artifacts/parse'
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from '@/domain/artifacts/types'
import { escapePointer } from '@/domain/json/pointer'
import { edgePlace, nodePlace, type Place, type RuleCode } from '@/domain/validation/rules'

export type Emit = (code: RuleCode, message: string, place: Place) => void

const text = (v: unknown): string => (typeof v === 'string' ? v : '')

/** The pairing, mapping and region rules of core's `ValidateBatchGateways` and `ValidateParallelGateways`. */
interface Kind {
  split: string
  join: string
  region: string
  /** The member of a join node that holds its config. */
  config: 'batch_join' | 'parallel_join'
}

const BATCH: Kind = { split: 'BATCH_SPLIT', join: 'BATCH_JOIN', region: 'batch region', config: 'batch_join' }
const PARALLEL: Kind = {
  split: 'PARALLEL_SPLIT',
  join: 'PARALLEL_JOIN',
  region: 'parallel region',
  config: 'parallel_join',
}

const DEFAULT_ITEMS_VARIABLE = '_items'

interface Graph {
  def: WorkflowDefinition
  /** The first node index of each id. */
  nodeAt: Map<string, number>
  /** Edge indices by `source_id`. */
  forward: Map<string, number[]>
  /** Edge indices by `target_id`. */
  reverse: Map<string, number[]>
}

function buildGraph(def: WorkflowDefinition): Graph {
  const nodeAt = new Map<string, number>()
  def.nodes.forEach((n, i) => {
    if (!nodeAt.has(text(n.id))) nodeAt.set(text(n.id), i)
  })
  const forward = new Map<string, number[]>()
  const reverse = new Map<string, number[]>()
  def.edges.forEach((e, i) => {
    forward.set(text(e.source_id), [...(forward.get(text(e.source_id)) ?? []), i])
    reverse.set(text(e.target_id), [...(reverse.get(text(e.target_id)) ?? []), i])
  })
  return { def, nodeAt, forward, reverse }
}

const isGateway = (n: WorkflowNode, type: string): boolean => n.type === 'GATEWAY' && n.gateway_type === type

function checkMappings(index: number, split: WorkflowNode, emit: Emit): void {
  const batch = isJsonObject(split.batch_gateway) ? split.batch_gateway : null
  const items = text(batch?.items_variable) || DEFAULT_ITEMS_VARIABLE
  const where = `BATCH_SPLIT node "${text(split.id)}"`
  const strip = (key: string): string => key.replace(/\?!?$/, '')
  const destinations = new Map<string, string>()
  for (const member of ['input_mapping', 'output_mapping'] as const) {
    const mapping = split[member]
    if (!isJsonObject(mapping)) continue
    for (const [raw, target] of Object.entries(mapping)) {
      const source = strip(raw)
      const destination = text(target)
      const place = nodePlace(index, split, `/${member}/${escapePointer(raw)}`)
      let message: string | null = null
      if (source === '' || destination === '') {
        message = `${where}: ${member} entries need both a source and a destination path`
      } else if (source === items || destination === items) {
        message = `${where}: ${member} cannot read or write the items variable "${items}"`
      } else if (member === 'input_mapping' && destination.startsWith('_')) {
        message = `${where}: input_mapping cannot write "${destination}"; names starting with "_" are reserved for the engine`
      } else if (member === 'output_mapping') {
        const other = destinations.get(destination)
        if (other !== undefined)
          message = `${where}: output_mapping writes "${destination}" from both "${other}" and "${source}"`
        destinations.set(destination, source)
      }
      if (message !== null) emit('batch_split_mapping', message, place)
    }
  }
}

function checkRegion(
  g: Graph,
  kind: Kind,
  splitIndex: number,
  joinIndex: number,
  pairedJoins: ReadonlyMap<string, number>,
  emit: Emit,
): void {
  const { nodes, edges } = g.def
  const splitId = text(nodes[splitIndex].id)
  const joinId = text(nodes[joinIndex].id)
  if ((g.forward.get(splitId) ?? []).length === 0) return

  // Forward from the split, stopping at the join.
  const inRegion = new Set<string>([splitId])
  const queue = [splitId]
  for (let head = 0; head < queue.length; head++) {
    for (const e of g.forward.get(queue[head]) ?? []) {
      const target = text(edges[e].target_id)
      if (target === joinId || inRegion.has(target)) continue
      inRegion.add(target)
      queue.push(target)
    }
  }
  // Backward from the join: every node that can reach it.
  const reaches = new Set<string>([joinId])
  const back = [joinId]
  for (let head = 0; head < back.length; head++) {
    for (const e of g.reverse.get(back[head]) ?? []) {
      const source = text(edges[e].source_id)
      if (reaches.has(source)) continue
      reaches.add(source)
      back.push(source)
    }
  }

  const label = `${kind.split} node "${splitId}"`
  for (const id of inRegion) {
    const at = g.nodeAt.get(id)
    // A node that doesn't exist is the missing endpoint of an edge, reported as that.
    if (at === undefined) continue
    const node = nodes[at]
    const place = nodePlace(at, node)
    // A nested split of the same kind, whose join must stay inside this region; one with no join is reported as such.
    const nestedJoin = id !== splitId && isGateway(node, kind.split) ? pairedJoins.get(id) : undefined
    const nestedJoinId = nestedJoin === undefined ? null : text(nodes[nestedJoin].id)
    if (node.type === 'END') {
      emit(
        'region_end',
        `${label} has a path reaching END node "${id}" without passing through its paired ${kind.join} "${joinId}"`,
        place,
      )
    } else if ((g.forward.get(id) ?? []).length === 0) {
      emit('region_dead_end', `${label}: its region contains dead-end node "${id}" with no outgoing edges`, place)
    } else if (!reaches.has(id)) {
      emit(
        'region_no_join',
        `${label}: its region contains node "${id}", which cannot reach its paired ${kind.join} "${joinId}"`,
        place,
      )
    } else if (nestedJoinId !== null && !inRegion.has(nestedJoinId)) {
      emit(
        'region_nested_join',
        `${label} contains nested ${kind.split} "${id}" whose paired ${kind.join} "${nestedJoinId}" is outside the ${kind.region}`,
        place,
      )
    } else if (id !== splitId) {
      const outside = (g.reverse.get(id) ?? []).find((e) => !inRegion.has(text(edges[e].source_id)))
      if (outside !== undefined) {
        emit(
          'region_entry',
          `${label}: its region contains node "${id}" with an incoming edge from outside the ${kind.region} (from "${text(edges[outside].source_id)}")`,
          edgePlace(outside, edges[outside], '/target_id'),
        )
      }
    }
  }
  for (const e of g.reverse.get(joinId) ?? []) {
    const source = text(edges[e].source_id)
    if (inRegion.has(source)) continue
    emit(
      'join_entry',
      `${kind.join} node "${joinId}" has an incoming edge from node "${source}" outside its paired ${kind.split} "${splitId}" ${kind.region}`,
      edgePlace(e, edges[e], '/target_id'),
    )
  }
}

function checkKind(g: Graph, kind: Kind, emit: Emit): ReadonlyMap<string, number> {
  const { nodes } = g.def
  const joinOf = new Map<string, number>()
  const splits = new Map<string, number>()
  nodes.forEach((node, i) => {
    if (isGateway(node, kind.split) && !splits.has(text(node.id))) splits.set(text(node.id), i)
  })
  nodes.forEach((node, i) => {
    if (!isGateway(node, kind.join)) return
    const config = node[kind.config]
    const cfg = isJsonObject(config) ? config : null
    const split = text(cfg?.gateway_node_id)
    const where = `${kind.join} node "${text(node.id)}"`
    if (split === '') {
      emit(
        'join_gateway_missing',
        `${where}: ${kind.config}.gateway_node_id is required`,
        nodePlace(i, node, cfg === null ? `/${kind.config}` : `/${kind.config}/gateway_node_id`),
      )
      return
    }
    const place = nodePlace(i, node, `/${kind.config}/gateway_node_id`)
    if (kind === PARALLEL && isJsonObject(cfg?.merge_by_id)) {
      for (const [path, field] of Object.entries(cfg.merge_by_id)) {
        const at = nodePlace(i, node, `/parallel_join/merge_by_id/${escapePointer(path)}`)
        if (path.includes('.')) {
          emit(
            'merge_by_id_invalid',
            `${where}: merge_by_id key "${path}" must be a top-level workflow variable (nested dot-paths are not supported)`,
            at,
          )
        } else if (text(field) === '') {
          emit('merge_by_id_invalid', `${where}: merge_by_id key "${path}" has an empty ID field`, at)
        }
      }
    }
    if (!splits.has(split)) {
      emit('join_split_missing', `${where} references ${kind.split} node "${split}", which doesn't exist`, place)
      return
    }
    const earlier = joinOf.get(split)
    if (earlier !== undefined) {
      emit(
        'split_joins_multiple',
        `${kind.split} node "${split}" has multiple ${kind.join} nodes: "${text(nodes[earlier].id)}" and "${text(node.id)}"`,
        place,
      )
      return
    }
    joinOf.set(split, i)
  })
  for (const [id, i] of splits) {
    if (!joinOf.has(id)) {
      emit('split_join_missing', `${kind.split} node "${id}" has no paired ${kind.join}`, nodePlace(i, nodes[i]))
    }
  }
  return joinOf
}

/**
 * Core's checks of `PARALLEL` and `BATCH` gateways: each split has exactly one join that names it, a `BATCH_JOIN` has no
 * mappings, a split's mappings are well formed, and every path from a split reaches its join without leaving, entering
 * or dead-ending the region between them (`validateGatewayRegion`). Also warns of a `BATCH_SPLIT` whose branches go
 * straight to its join.
 */
export function checkGateways(def: WorkflowDefinition, emit: Emit): void {
  const g = buildGraph(def)
  for (const kind of [BATCH, PARALLEL]) {
    const pairs = checkKind(g, kind, emit)
    if (kind === BATCH) {
      def.nodes.forEach((node, i) => {
        if (isGateway(node, BATCH.join)) {
          for (const member of ['input_mapping', 'output_mapping'] as const) {
            const mapping = node[member]
            if (isJsonObject(mapping) && Object.keys(mapping).length > 0) {
              const split = text(isJsonObject(node.batch_join) ? node.batch_join.gateway_node_id : '')
              emit(
                'batch_join_mappings',
                `BATCH_JOIN node "${text(node.id)}": input_mapping and output_mapping belong on the paired BATCH_SPLIT "${split}"`,
                nodePlace(i, node, `/${member}`),
              )
              break
            }
          }
        }
        if (isGateway(node, BATCH.split)) checkMappings(i, node, emit)
      })
    }
    for (const [splitId, joinIndex] of pairs) {
      const splitIndex = g.nodeAt.get(splitId)
      if (splitIndex === undefined) continue
      checkRegion(g, kind, splitIndex, joinIndex, pairs, emit)
      if (kind === BATCH) emptySplit(g, splitIndex, text(def.nodes[joinIndex].id), emit)
    }
  }
}

const EMPTY_SPLIT = 'split has no work between it and its join; it only parks items that match no branch'

function emptySplit(g: Graph, splitIndex: number, joinId: string, emit: Emit): void {
  const split = g.def.nodes[splitIndex]
  const out: WorkflowEdge[] = (g.forward.get(text(split.id)) ?? []).map((e) => g.def.edges[e])
  if (out.length > 0 && out.every((e) => text(e.target_id) === joinId)) {
    emit('empty_batch_split', EMPTY_SPLIT, nodePlace(splitIndex, split))
  }
}
