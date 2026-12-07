import { isJsonObject } from '@/domain/artifacts/parse'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { humanizeId } from '@/domain/displayNames'

export interface WorkflowRegion {
  kind: 'BATCH' | 'PARALLEL' | 'EXCLUSIVE'
  /** File index of the split gateway. */
  split: number
  /** File index of the join gateway. */
  join: number
  /** File indices, ascending, including the split, the join and every nested region's nodes. */
  members: readonly number[]
  /** The split of the smallest region that holds this one, or null. */
  parent: number | null
  tasks: number
  gateways: number
}

interface Flow {
  /** The first node at each id. */
  byId: Map<string, number>
  out: number[][]
  into: number[][]
}

function flowOf(definition: WorkflowDefinition): Flow {
  const byId = new Map<string, number>()
  definition.nodes.forEach((n, i) => {
    if (typeof n.id === 'string' && !byId.has(n.id)) byId.set(n.id, i)
  })
  const out: number[][] = definition.nodes.map(() => [])
  const into: number[][] = definition.nodes.map(() => [])
  for (const e of definition.edges) {
    const from = byId.get(e.source_id)
    const to = byId.get(e.target_id)
    if (from === undefined || to === undefined) continue
    out[from].push(to)
    into[to].push(from)
  }
  return { byId, out, into }
}

/** The nodes reachable from `from` without passing through `stop`, including `from`; `stop` is included when reached. */
function reach(flow: Flow, from: number, stop: number): Set<number> {
  const seen = new Set<number>([from])
  const pending = [from]
  while (pending.length > 0) {
    const at = pending.pop() as number
    if (at === stop) continue
    for (const next of flow.out[at]) {
      if (!seen.has(next)) {
        seen.add(next)
        pending.push(next)
      }
    }
  }
  return seen
}

/**
 * The members of the region from `split` to `join`, or null when it isn't closed: the join isn't reached, an END is
 * reached before it, or a member other than the split takes an edge from outside.
 */
function closedMembers(definition: WorkflowDefinition, flow: Flow, split: number, join: number): number[] | null {
  const seen = reach(flow, split, join)
  if (!seen.has(join)) return null
  for (const i of seen) if (i !== join && definition.nodes[i].type === 'END') return null
  for (const i of seen) {
    if (i === split) continue
    if (flow.into[i].some((from) => !seen.has(from))) return null
  }
  return [...seen].sort((a, b) => a - b)
}

function counts(definition: WorkflowDefinition, members: readonly number[]): { tasks: number; gateways: number } {
  let tasks = 0
  let gateways = 0
  for (const i of members) {
    const type = definition.nodes[i].type
    if (type === 'TASK' || type === 'SPLIT_TASK') tasks++
    else if (type === 'GATEWAY') gateways++
  }
  return { tasks, gateways }
}

/** The EXCLUSIVE_JOIN with the fewest members that every path from `split` reaches before an END. */
function exclusiveJoin(definition: WorkflowDefinition, flow: Flow, split: number): number | null {
  let best: { join: number; size: number } | null = null
  definition.nodes.forEach((n, join) => {
    if (n.type !== 'GATEWAY' || n.gateway_type !== 'EXCLUSIVE_JOIN') return
    const seen = reach(flow, split, join)
    if (!seen.has(join)) return
    for (const i of seen) if (i !== join && definition.nodes[i].type === 'END') return
    if (best === null || seen.size < best.size) best = { join, size: seen.size }
  })
  return (best as { join: number } | null)?.join ?? null
}

/** The join a split pairs with through `batch_join` or `parallel_join` on a join of `joinType`. */
function joinByReference(
  definition: WorkflowDefinition,
  flow: Flow,
  joinType: string,
  member: 'batch_join' | 'parallel_join',
): Map<number, number> {
  const pairs = new Map<number, number>()
  definition.nodes.forEach((n, join) => {
    if (n.type !== 'GATEWAY' || n.gateway_type !== joinType) return
    const block = n[member]
    if (!isJsonObject(block) || typeof block.gateway_node_id !== 'string') return
    const split = flow.byId.get(block.gateway_node_id)
    if (split !== undefined && !pairs.has(split)) pairs.set(split, join)
  })
  return pairs
}

/**
 * The closed split/join regions of a workflow: BATCH and PARALLEL pairs by the join's `gateway_node_id`, and EXCLUSIVE
 * pairs by the nearest join every path reaches. A region counts only when it is closed: only its split takes edges from
 * outside, and only its join leads outside.
 */
export function findRegions(definition: WorkflowDefinition): WorkflowRegion[] {
  const flow = flowOf(definition)
  const candidates: { kind: WorkflowRegion['kind']; split: number; join: number }[] = []
  const batch = joinByReference(definition, flow, 'BATCH_JOIN', 'batch_join')
  const parallel = joinByReference(definition, flow, 'PARALLEL_JOIN', 'parallel_join')
  definition.nodes.forEach((n, split) => {
    if (n.type !== 'GATEWAY') return
    if (n.gateway_type === 'BATCH_SPLIT' && batch.has(split)) {
      candidates.push({ kind: 'BATCH', split, join: batch.get(split) as number })
    } else if (n.gateway_type === 'PARALLEL_SPLIT' && parallel.has(split)) {
      candidates.push({ kind: 'PARALLEL', split, join: parallel.get(split) as number })
    } else if (n.gateway_type === 'EXCLUSIVE_SPLIT') {
      const join = exclusiveJoin(definition, flow, split)
      if (join !== null) candidates.push({ kind: 'EXCLUSIVE', split, join })
    }
  })

  const found: Omit<WorkflowRegion, 'parent'>[] = []
  for (const { kind, split, join } of candidates) {
    const members = closedMembers(definition, flow, split, join)
    if (members === null) continue
    found.push({ kind, split, join, members, ...counts(definition, members) })
  }
  return found.map((region) => {
    let parent: (typeof found)[number] | null = null
    for (const other of found) {
      if (other === region || other.members.length <= region.members.length) continue
      if (!region.members.every((i) => other.members.includes(i))) continue
      if (parent === null || other.members.length < parent.members.length) parent = other
    }
    return { ...region, parent: parent === null ? null : parent.split }
  })
}

/** The split's id without a trailing `split`, `gw` or `gateway` word, read as a sentence. */
function defaultName(definition: WorkflowDefinition, split: number): string {
  const id = typeof definition.nodes[split]?.id === 'string' ? definition.nodes[split].id : ''
  const words = id.split('_')
  const last = words[words.length - 1]?.toLowerCase()
  const trimmed =
    words.length > 1 && (last === 'split' || last === 'gw' || last === 'gateway') ? words.slice(0, -1) : words
  return humanizeId(trimmed.join('_'))
}

/** What a region is called: the stored name, else the split's `name`, else a readable form of the split's id. */
export function regionName(
  region: WorkflowRegion,
  definition: WorkflowDefinition,
  names?: ReadonlyMap<string, string>,
): string {
  const id = definition.nodes[region.split]?.id
  const stored = typeof id === 'string' ? names?.get(id) : undefined
  if (stored !== undefined && stored.trim() !== '') return stored
  return builtInRegionName(region.split, definition)
}

/** The name a region has when none is stored: the split's `name`, else its id read as a sentence. */
export function builtInRegionName(split: number, definition: WorkflowDefinition): string {
  const name = definition.nodes[split]?.name
  return typeof name === 'string' && name.trim() !== '' ? name : defaultName(definition, split)
}
