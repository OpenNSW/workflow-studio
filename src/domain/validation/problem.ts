import type { ArtifactRef } from '@/domain/artifacts/types'

export type Severity = 'error' | 'warning'

/** The code that enforces a rule: the repo, the file in it and the function or type. */
export interface RuleSource {
  repo: 'core' | 'host' | 'studio'
  file: string
  symbol: string
}

/** One thing wrong, or doubtful, in one artifact. A superset of `SaveProblem`. */
export interface Problem {
  severity: Severity
  /** A key of `RULES`, or `plugin_property`, `plugin_property_for_node` or `check_failed`. */
  code: string
  message: string
  artifact: ArtifactRef
  /** Workspace path of the file the pointer is in. */
  path: string
  /** JSON pointer into the file; empty for the whole file. */
  pointer: string
  nodeId?: string
  nodeIndex?: number
  edgeId?: string
  edgeIndex?: number
  source: RuleSource
}

/** The segments of a pointer, a number where the segment is one, for ordering in document order. */
function segments(pointer: string): (number | string)[] {
  return pointer
    .split('/')
    .slice(1)
    .map((s) => (/^\d+$/.test(s) ? Number(s) : s))
}

function comparePointers(a: string, b: string): number {
  const x = segments(a)
  const y = segments(b)
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const [a, b] = [x[i], y[i]]
    if (a === b) continue
    if (typeof a === 'number' && typeof b === 'number') return a - b
    return String(a) < String(b) ? -1 : 1
  }
  return x.length - y.length
}

/** Errors first, then by file path, then in document order. */
export function compareProblems(a: Problem, b: Problem): number {
  if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1
  if (a.path !== b.path) return a.path < b.path ? -1 : 1
  return comparePointers(a.pointer, b.pointer)
}
