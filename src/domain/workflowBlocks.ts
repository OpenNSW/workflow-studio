import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { findRegions, type WorkflowRegion } from '@/domain/workflowRegions'

/**
 * A single-entry single-exit part of a workflow that the canvas can draw as one box. Only `entry` takes edges from
 * outside it, and every edge that leaves it goes to `exit`.
 */
export interface WorkflowBlock {
  /** Position in the list `findBlocks` returns. */
  id: number
  /** What a viewer's collapsed state stores: the split's id for a paired region, else `<entry id>→<exit id>`. */
  key: string
  /** File index of the only member that takes edges from outside. */
  entry: number
  /** File index of the node every edge out of the block reaches; null when the block runs to the workflow's end. */
  exit: number | null
  /** File indices, ascending. */
  members: readonly number[]
  /** The smallest block that holds this one, or null. */
  parent: number | null
  /** The blocks this one holds directly, largest first. */
  children: readonly number[]
  /** How many blocks hold this one. */
  depth: number
  /** The split/join region this block is, when it is one. */
  region: WorkflowRegion | null
  tasks: number
  gateways: number
}

/** How many boxes the canvas aims to show at most when it opens a workflow. */
export const VIEW_BUDGET = 20

/** The fewest members a block needs for the canvas to collapse it by itself. */
export const AUTO_COLLAPSE_MIN = 2

/** A block holding at least this share of a workflow's nodes says little as one box; the overview opens it. */
export const WHOLE_SHARE = 0.9

/** The separator between the entry and exit ids in a block key; the exit side is empty past the workflow's end. */
export const KEY_ARROW = '→'

interface Flow {
  /** Node count; index `n` is the virtual end after every node with no out-edge. */
  n: number
  out: number[][]
  into: number[][]
}

function flowOf(definition: WorkflowDefinition): Flow {
  const byId = new Map<string, number>()
  definition.nodes.forEach((node, i) => {
    if (typeof node.id === 'string' && !byId.has(node.id)) byId.set(node.id, i)
  })
  const n = definition.nodes.length
  const out: Set<number>[] = Array.from({ length: n + 1 }, () => new Set())
  const into: Set<number>[] = Array.from({ length: n + 1 }, () => new Set())
  for (const e of definition.edges) {
    const from = byId.get(e.source_id)
    const to = byId.get(e.target_id)
    if (from === undefined || to === undefined) continue
    out[from].add(to)
    into[to].add(from)
  }
  for (let i = 0; i < n; i++) {
    if (out[i].size === 0) {
      out[i].add(n)
      into[n].add(i)
    }
  }
  return { n, out: out.map((s) => [...s]), into: into.map((s) => [...s]) }
}

/** A set of node indices as 32-bit words, for fast subset and overlap tests. */
type Bits = Uint32Array

function bitsOf(n: number, members: Iterable<number>): Bits {
  const bits = new Uint32Array(Math.ceil((n + 1) / 32))
  for (const i of members) bits[i >>> 5] |= 1 << (i & 31)
  return bits
}

function subset(a: Bits, b: Bits): boolean {
  for (let w = 0; w < a.length; w++) if ((a[w] & ~b[w]) !== 0) return false
  return true
}

function disjoint(a: Bits, b: Bits): boolean {
  for (let w = 0; w < a.length; w++) if ((a[w] & b[w]) !== 0) return false
  return true
}

/** The order a depth-first walk from the START nodes, then from every other node, first reaches each node. */
function walkOrder(definition: WorkflowDefinition, flow: Flow): number[] {
  const rank = new Array<number>(flow.n).fill(-1)
  let next = 0
  const visit = (root: number) => {
    if (rank[root] !== -1) return
    const stack = [root]
    while (stack.length > 0) {
      const at = stack.pop() as number
      if (at === flow.n || rank[at] !== -1) continue
      rank[at] = next++
      for (let k = flow.out[at].length - 1; k >= 0; k--) stack.push(flow.out[at][k])
    }
  }
  definition.nodes.forEach((node, i) => {
    if (node.type === 'START') visit(i)
  })
  for (let i = 0; i < flow.n; i++) visit(i)
  return rank
}

interface Candidate {
  entry: number
  exit: number | null
  members: number[]
  bits: Bits
  region: WorkflowRegion | null
  /** 0 for a paired region, 1 for a block that isn't a run of smaller ones, 2 for a run. */
  tier: number
}

/**
 * The members of the block from `s` to `t` (`t` may be the virtual end), or null when there is none: the nodes reached
 * from `s` without passing `t` must reach `t`, number at least `min`, hold no START, take edges from outside only at `s`
 * and leave only to `t`.
 */
function blockFrom(
  definition: WorkflowDefinition,
  flow: Flow,
  s: number,
  t: number,
  min: number,
): { members: number[]; bits: Bits } | null {
  const seen = new Uint8Array(flow.n + 1)
  seen[s] = 1
  const members = [s]
  let reachesExit = false
  for (let k = 0; k < members.length; k++) {
    for (const next of flow.out[members[k]]) {
      if (next === t) {
        reachesExit = true
        continue
      }
      // An edge to the virtual end leaves the block somewhere other than its exit.
      if (next === flow.n) return null
      if (seen[next] === 0) {
        seen[next] = 1
        members.push(next)
      }
    }
  }
  if (!reachesExit || members.length < min) return null
  for (const m of members) {
    if (definition.nodes[m].type === 'START') return null
    if (m !== s && flow.into[m].some((from) => seen[from] === 0)) return null
  }
  members.sort((a, b) => a - b)
  return { members, bits: bitsOf(flow.n, members) }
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

const idOf = (definition: WorkflowDefinition, i: number): string => {
  const id = definition.nodes[i]?.id
  return typeof id === 'string' ? id : ''
}

/** The key a block is stored by: the split's id for a paired region, else its entry and exit ids. */
function keyOf(definition: WorkflowDefinition, c: Candidate): string {
  if (c.region !== null) return idOf(definition, c.region.split)
  return `${idOf(definition, c.entry)}${KEY_ARROW}${c.exit === null ? '' : idOf(definition, c.exit)}`
}

/**
 * The blocks of a workflow as a tree: every pair of blocks is nested or disjoint. Paired split/join regions come first,
 * then blocks that aren't a run of smaller blocks one after another, then such runs, smallest first in each group; a
 * block that overlaps one already kept without holding it or being held by it is left out.
 */
export function findBlocks(definition: WorkflowDefinition): WorkflowBlock[] {
  const flow = flowOf(definition)
  const { n } = flow
  if (n === 0) return []
  const rank = walkOrder(definition, flow)

  // valid[s] holds every t (including the virtual end) for which s…t is a block of any size, for the run test.
  const valid = Array.from({ length: n }, () => new Map<number, { members: number[]; bits: Bits }>())
  for (let s = 0; s < n; s++) {
    for (let t = 0; t <= n; t++) {
      if (t === s) continue
      const found = blockFrom(definition, flow, s, t, 1)
      if (found !== null) valid[s].set(t, found)
    }
  }

  const candidates: Candidate[] = []
  const byMembers = new Map<string, Candidate>()
  for (const region of findRegions(definition)) {
    const outs = flow.out[region.join]
    const exit = outs.length === 1 && outs[0] !== n ? outs[0] : null
    const members = [...region.members]
    const c: Candidate = { entry: region.split, exit, members, bits: bitsOf(n, members), region, tier: 0 }
    const key = members.join(',')
    if (!byMembers.has(key)) {
      byMembers.set(key, c)
      candidates.push(c)
    }
  }
  for (let s = 0; s < n; s++) {
    for (const [t, found] of valid[s]) {
      if (found.members.length < 2) continue
      const key = found.members.join(',')
      if (byMembers.has(key)) continue
      // A run: some member m after the entry closes a smaller block s…m, so this block is that one and then m…t.
      const run = found.members.some((m) => m !== s && valid[s].has(m))
      const c: Candidate = { entry: s, exit: t === n ? null : t, ...found, region: null, tier: run ? 2 : 1 }
      byMembers.set(key, c)
      candidates.push(c)
    }
  }
  candidates.sort(
    (a, b) =>
      a.tier - b.tier ||
      a.members.length - b.members.length ||
      rank[a.entry] - rank[b.entry] ||
      (a.exit ?? n) - (b.exit ?? n),
  )

  let kept: Candidate[] = []
  for (const c of candidates) {
    if (kept.every((k) => subset(c.bits, k.bits) || subset(k.bits, c.bits) || disjoint(c.bits, k.bits))) kept.push(c)
  }

  // Smallest first, so a block's parent is the first later block that holds it.
  const parentsOf = (list: readonly Candidate[]): (number | null)[] =>
    list.map((c, i) => {
      for (let j = i + 1; j < list.length; j++) {
        if (list[j].members.length > c.members.length && subset(c.bits, list[j].bits)) return j
      }
      return null
    })
  kept.sort((a, b) => a.members.length - b.members.length || rank[a.entry] - rank[b.entry])
  // A block one node smaller than the block holding it adds a level that shows almost nothing new: of the two, a paired
  // region stays, else the larger one.
  for (;;) {
    const parents = parentsOf(kept)
    const drop = kept.findIndex((c, i) => {
      const p = parents[i]
      return p !== null && kept[p].members.length - c.members.length <= 1
    })
    if (drop === -1) break
    const holder = parents[drop] as number
    const gone = kept[drop].region !== null && kept[holder].region === null ? holder : drop
    kept = kept.filter((_, i) => i !== gone)
  }
  const parent = parentsOf(kept)
  const children: number[][] = kept.map(() => [])
  parent.forEach((p, i) => {
    if (p !== null) children[p].push(i)
  })
  const depth = (i: number): number => {
    const p = parent[i]
    return p === null ? 0 : 1 + depth(p)
  }
  return kept.map((c, i) => ({
    id: i,
    key: keyOf(definition, c),
    entry: c.entry,
    exit: c.exit,
    members: c.members,
    parent: parent[i],
    children: [...children[i]].sort((a, b) => kept[b].members.length - kept[a].members.length || a - b),
    depth: depth(i),
    region: c.region,
    ...counts(definition, c.members),
  }))
}

/** The collapsed blocks no other collapsed block holds: the ones drawn as boxes. */
export function outermostCollapsed(blocks: readonly WorkflowBlock[], collapsed: ReadonlySet<number>): WorkflowBlock[] {
  return blocks.filter((b) => {
    if (!collapsed.has(b.id)) return false
    for (let at = b.parent; at !== null; at = blocks[at].parent) if (collapsed.has(at)) return false
    return true
  })
}

/** How many boxes the canvas draws for `nodeCount` nodes with `collapsed` drawn as one box each. */
export function visibleCount(
  blocks: readonly WorkflowBlock[],
  collapsed: ReadonlySet<number>,
  nodeCount: number,
): number {
  const outer = outermostCollapsed(blocks, collapsed)
  return nodeCount - outer.reduce((sum, b) => sum + b.members.length, 0) + outer.length
}

/** Whether the view with the blocks of `cut` collapsed fits where it is shown. */
export type FitsView = (cut: readonly number[]) => boolean

/**
 * Collapses `start` and then, largest first, opens a collapsed block whenever the opened view keeps `size`'s box count
 * within `budget` and `fits`; while fewer than `floor` boxes show, the opening needn't fit. `size` counts the nodes of a
 * part of the workflow that holds `start`; opening a block shows its children of at least `AUTO_COLLAPSE_MIN` members as
 * boxes.
 */
function greedyCut(
  blocks: readonly WorkflowBlock[],
  start: number[],
  size: number,
  { budget, floor = 0, fits = () => true }: { budget: number; floor?: number; fits?: FitsView },
): number[] {
  let cut = start.filter((i) => blocks[i].members.length >= AUTO_COLLAPSE_MIN)
  const shown = (c: number[]) => size - c.reduce((sum, i) => sum + blocks[i].members.length, 0) + c.length
  for (;;) {
    const order = [...cut].sort((a, b) => blocks[b].members.length - blocks[a].members.length || a - b)
    const underFloor = shown(cut) < floor
    let next: number[] | null = null
    for (const i of order) {
      const opened = [
        ...cut.filter((x) => x !== i),
        ...blocks[i].children.filter((k) => blocks[k].members.length >= AUTO_COLLAPSE_MIN),
      ]
      if (shown(opened) <= budget && (underFloor || fits(opened))) {
        next = opened
        break
      }
    }
    if (next === null) return cut
    cut = next
  }
}

/** The blocks an overview starts from: the outermost ones, looking inside any that holds `WHOLE_SHARE` of the nodes. */
function overviewTops(blocks: readonly WorkflowBlock[], nodeCount: number): number[] {
  const tops: number[] = []
  const pending = blocks.filter((b) => b.parent === null).map((b) => b.id)
  while (pending.length > 0) {
    const at = pending.shift() as number
    if (blocks[at].members.length >= WHOLE_SHARE * nodeCount) pending.push(...blocks[at].children)
    else tops.push(at)
  }
  return tops
}

/**
 * The blocks the canvas collapses when a workflow opens and the canvas's size isn't known: none when it has at most
 * `budget` nodes; else the outermost blocks (see `overviewTops`), with the largest opened again while the view stays
 * within `budget` boxes.
 */
export function overviewCut(blocks: readonly WorkflowBlock[], nodeCount: number, budget = VIEW_BUDGET): number[] {
  if (nodeCount <= budget) return []
  return greedyCut(blocks, overviewTops(blocks, nodeCount), nodeCount, { budget }).sort((a, b) => a - b)
}

/** The fewest boxes an overview shows when its blocks allow it, even when fewer would fit. */
export const OVERVIEW_FLOOR = 5

/**
 * The blocks the canvas collapses when a workflow opens in a view `fits` judges: none when the whole workflow fits;
 * else the outermost blocks, with the largest opened again while the view still fits and shows at most `budget` boxes,
 * and opened regardless of fit until it shows `floor` boxes. A view that doesn't fit even with the outermost blocks
 * collapsed keeps them collapsed, unless the workflow has at most `budget` nodes: then it opens fully expanded.
 */
export function fittingCut(
  blocks: readonly WorkflowBlock[],
  nodeCount: number,
  fits: FitsView,
  { budget = VIEW_BUDGET, floor = OVERVIEW_FLOOR }: { budget?: number; floor?: number } = {},
): number[] {
  if (fits([])) return []
  const cut = greedyCut(blocks, overviewTops(blocks, nodeCount), nodeCount, { budget, floor, fits })
  // Folding up a workflow within the budget is worth it only when that makes it fit.
  if (nodeCount <= budget && !fits(cut)) return []
  return cut.sort((a, b) => a - b)
}

/**
 * The collapsed set after opening `block` one level: it is no longer collapsed, and its children are, as far as needed
 * to show its inside in at most `budget` boxes. A block with at most `budget` members opens fully.
 */
export function expandOneLevel(
  blocks: readonly WorkflowBlock[],
  collapsed: ReadonlySet<number>,
  block: number,
  budget = VIEW_BUDGET,
): Set<number> {
  const next = new Set(collapsed)
  next.delete(block)
  const b = blocks[block]
  if (b === undefined || b.members.length <= budget) return next
  for (const i of greedyCut(blocks, [...b.children], b.members.length, { budget })) next.add(i)
  return next
}

/** The collapsed set with every collapsed block that holds `node` opened one level at a time until `node` is drawn. */
export function revealNode(
  blocks: readonly WorkflowBlock[],
  collapsed: ReadonlySet<number>,
  node: number,
  budget = VIEW_BUDGET,
): Set<number> {
  let next = new Set(collapsed)
  for (;;) {
    const holder = outermostCollapsed(blocks, next).find((b) => b.members.includes(node))
    if (holder === undefined) return next
    next = expandOneLevel(blocks, next, holder.id, budget)
  }
}
