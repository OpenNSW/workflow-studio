import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { humanizeId } from '@/domain/displayNames'
import type { WorkflowBlock } from '@/domain/workflowBlocks'
import { regionName } from '@/domain/workflowRegions'
import { leadingComparison } from '@/canvas/graph/format'

/** What a block's box and the inspector say about it. */
export interface BlockLabel {
  /** A paired split/join region, or any other block. */
  kind: 'region' | 'block'
  name: string
  /** How many members there are besides the entry. */
  more: number
  tasks: number
  gateways: number
  /** What the entry gateway decides on, as `by <variable>: <value> | <value>`; null when it isn't one decision. */
  decision: string | null
}

/** The value an out-edge with no condition, or with `true`, stands for. */
const OTHERWISE = 'otherwise'

/**
 * What a gateway decides on, read from its out-edges' conditions: `by item.inspection_type: lab | visual | none` when
 * every condition starts by comparing the same variable, else null. Values repeat once at most, in edge order.
 */
export function decisionSummary(definition: WorkflowDefinition, nodeIndex: number): string | null {
  const id = definition.nodes[nodeIndex]?.id
  if (typeof id !== 'string') return null
  const conditions = definition.edges.filter((e) => e.source_id === id).map((e) => e.condition)
  if (conditions.length < 2) return null
  let variable: string | null = null
  const values: string[] = []
  for (const condition of conditions) {
    const text = typeof condition === 'string' ? condition.trim() : ''
    if (text === '' || text === 'true') {
      values.push(OTHERWISE)
      continue
    }
    const leading = leadingComparison(text)
    if (leading === null || (variable !== null && leading.variable !== variable)) return null
    variable = leading.variable
    values.push(leading.value)
  }
  if (variable === null) return null
  return `by ${variable}: ${[...new Set(values)].join(' | ')}`
}

const nonEmpty = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null)

/**
 * A block's label, from the workflow alone: a paired region's stored name or its split's name; else the entry's name or
 * title (`titles`, by file index), then for a gateway what it decides on, then its id read as a sentence.
 */
export function blockLabel(
  block: WorkflowBlock,
  definition: WorkflowDefinition,
  titles: ReadonlyMap<number, string>,
  names?: ReadonlyMap<string, string>,
): BlockLabel {
  const entry = definition.nodes[block.entry]
  const decision = entry?.type === 'GATEWAY' ? decisionSummary(definition, block.entry) : null
  const name =
    block.region !== null
      ? regionName(block.region, definition, names)
      : (nonEmpty(entry?.name) ??
        (entry?.type === 'GATEWAY' ? decision : null) ??
        titles.get(block.entry) ??
        humanizeId(typeof entry?.id === 'string' ? entry.id : ''))
  return {
    kind: block.region !== null ? 'region' : 'block',
    name,
    more: block.members.length - 1,
    tasks: block.tasks,
    gateways: block.gateways,
    decision,
  }
}
