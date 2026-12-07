import { plural } from '@/domain/validation/text'
import type { Problem, Severity } from '@/domain/validation/problem'
import type { BehindPart, BehindSummary } from '@/domain/validation/validate'
import type { WorkflowLayout } from '@/canvas/graph/layout'
import type { ElementKey } from '@/canvas/graph/selection'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'

/** What a node, edge or region box says about the problems at or behind it. */
export interface CanvasMarker {
  /** `error` when any of the counted problems is one. */
  severity: Severity
  errors: number
  warnings: number
  /** What the element's accessible description reads. */
  description: string
}

/** `1 error`, `2 warnings` or `1 error and 2 warnings`. */
export function countsText(errors: number, warnings: number): string {
  const parts = [errors > 0 ? plural(errors, 'error') : '', warnings > 0 ? plural(warnings, 'warning') : '']
  return parts.filter((p) => p !== '').join(' and ')
}

const ROLE: Record<BehindPart['role'], string> = {
  task_template: 'task template',
  task_workflow: 'task-level workflow',
  step_template: 'step template',
  render_config: 'render config',
}

function behindLines(summary: BehindSummary): string[] {
  return summary.parts.map((p) => `${ROLE[p.role]} \`${p.ref.id}\` has ${countsText(p.errors, p.warnings)}`)
}

function marker(errors: number, warnings: number, lines: string[]): CanvasMarker {
  return { severity: errors > 0 ? 'error' : 'warning', errors, warnings, description: lines.join('; ') }
}

/**
 * The marker of each node and edge that has problems, and of each TASK node with problems behind it. A problem whose
 * element isn't drawn (a repeated node id, an edge with both ends missing) has none; the Problems tab lists it.
 */
export function canvasMarkers(
  graph: WorkflowGraph,
  problems: readonly Problem[],
  behind: ReadonlyMap<number, BehindSummary>,
): Map<ElementKey, CanvasMarker> {
  const found = new Map<ElementKey, { errors: number; warnings: number; lines: string[] }>()
  const entry = (key: ElementKey) => {
    const kept = found.get(key) ?? { errors: 0, warnings: 0, lines: [] }
    found.set(key, kept)
    return kept
  }
  for (const p of problems) {
    let key: ElementKey | null = null
    if (p.nodeIndex !== undefined && graph.nodeAt(p.nodeIndex) !== undefined) key = `n${p.nodeIndex}`
    else if (p.edgeIndex !== undefined && (graph.edgeAt(p.edgeIndex) ?? graph.danglingAt(p.edgeIndex)) !== undefined) {
      key = `e${p.edgeIndex}`
    }
    if (key === null) continue
    const e = entry(key)
    if (p.severity === 'error') e.errors++
    else e.warnings++
    e.lines.push(p.message)
  }
  for (const [index, summary] of behind) {
    if (graph.nodeAt(index) === undefined) continue
    const e = entry(`n${index}`)
    e.errors += summary.errors
    e.warnings += summary.warnings
    e.lines.push(...behindLines(summary))
  }
  return new Map([...found].map(([key, e]) => [key, marker(e.errors, e.warnings, e.lines)]))
}

/**
 * `markers` with those of the nodes and edges a collapsed region hides moved onto its box, `r<split>`, which says how many
 * errors and warnings lie inside. Without a collapsed region the markers are returned as they are.
 */
export function rollUpMarkers(
  markers: ReadonlyMap<ElementKey, CanvasMarker>,
  graph: WorkflowGraph,
  layout: Pick<WorkflowLayout, 'regionOf' | 'routes' | 'regionBoxes'>,
): ReadonlyMap<ElementKey, CanvasMarker> {
  if (layout.regionBoxes.length === 0) return markers
  const out = new Map<ElementKey, CanvasMarker>()
  const inside = new Map<number, { errors: number; warnings: number }>()
  for (const [key, m] of markers) {
    const at = Number(key.slice(1))
    let split: number | undefined
    if (key.startsWith('n')) split = layout.regionOf.get(at)
    else if (key.startsWith('e') && !layout.routes.has(at)) {
      // An edge that isn't drawn lies inside a box or is drawn as another edge into or out of one.
      const edge = graph.edgeAt(at)
      split = edge === undefined ? undefined : (layout.regionOf.get(edge.source) ?? layout.regionOf.get(edge.target))
    }
    if (split === undefined) {
      out.set(key, m)
      continue
    }
    const sum = inside.get(split) ?? { errors: 0, warnings: 0 }
    sum.errors += m.errors
    sum.warnings += m.warnings
    inside.set(split, sum)
  }
  for (const [split, sum] of inside) {
    const kept = out.get(`r${split}`)
    const errors = sum.errors + (kept?.errors ?? 0)
    const warnings = sum.warnings + (kept?.warnings ?? 0)
    out.set(`r${split}`, marker(errors, warnings, [`${countsText(errors, warnings)} inside this region`]))
  }
  return out
}
