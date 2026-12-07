import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'

export interface FoundNode {
  /** File index of the node. */
  index: number
  id: string
  title: string
  /** The split of the collapsed region that hides the node, or null when it is drawn. */
  inRegion: number | null
}

export const FIND_LIMIT = 20

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[\s_\-.]+/)
    .filter((w) => w !== '')

/**
 * The nodes that match `query`, best first. A node matches when every word of the query is part of its title, its id or
 * its task template id, ignoring case; words are split on spaces, `_`, `-` and `.`. A node whose id or title equals the
 * whole trimmed query comes first; the rest follow in file order. `hiddenIn` maps a hidden node to its region's split.
 */
export function findNodes(
  graph: WorkflowGraph,
  titles: ReadonlyMap<number, string>,
  query: string,
  hiddenIn: ReadonlyMap<number, number> = new Map(),
  limit = FIND_LIMIT,
): FoundNode[] {
  const wanted = words(query)
  if (wanted.length === 0) return []
  const whole = query.trim().toLowerCase()
  const exact: FoundNode[] = []
  const rest: FoundNode[] = []
  for (const n of graph.nodes) {
    const title = titles.get(n.index) ?? n.label
    const fields = [title, n.id, n.taskTemplateId ?? ''].map((f) => f.toLowerCase())
    if (!wanted.every((word) => fields.some((f) => f.includes(word)))) continue
    const found: FoundNode = { index: n.index, id: n.id, title, inRegion: hiddenIn.get(n.index) ?? null }
    if (fields[0] === whole || fields[1] === whole) exact.push(found)
    else rest.push(found)
  }
  return [...exact, ...rest].slice(0, Math.max(0, limit))
}
