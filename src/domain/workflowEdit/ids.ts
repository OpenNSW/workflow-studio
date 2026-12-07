import type { WorkflowDefinition } from '@/domain/artifacts/types'

export interface IdProblem {
  code: 'empty_id' | 'duplicate_id'
  message: string
}

function smallestUnused(taken: ReadonlySet<string>, name: (n: number) => string): string {
  for (let n = 1; ; n++) {
    const candidate = name(n)
    if (!taken.has(candidate)) return candidate
  }
}

/** `<type>_<n>` in lower case, with the smallest n ≥ 1 no node uses. */
export function nextNodeId(d: WorkflowDefinition, type: string): string {
  const taken = new Set(d.nodes.map((n) => n.id))
  return smallestUnused(taken, (n) => `${type.toLowerCase()}_${n}`)
}

/** `e<n>`, with the smallest n ≥ 1 no edge uses. */
export function nextEdgeId(d: WorkflowDefinition): string {
  const taken = new Set(d.edges.map((e) => e.id))
  return smallestUnused(taken, (n) => `e${n}`)
}

function check(
  ids: readonly unknown[],
  id: string,
  exceptIndex: number | null,
  noun: 'Node' | 'Edge',
): IdProblem | null {
  if (id === '') return { code: 'empty_id', message: `${noun} id can’t be empty` }
  if (ids.some((other, i) => i !== exceptIndex && other === id)) {
    return { code: 'duplicate_id', message: `${noun} id "${id}" is already used by another ${noun.toLowerCase()}` }
  }
  return null
}

/** Why `id` can't be the id of the node at `exceptIndex` (or of a new node, when null); null when it can. */
export function checkNodeId(d: WorkflowDefinition, id: string, exceptIndex: number | null): IdProblem | null {
  return check(
    d.nodes.map((n) => n.id),
    id,
    exceptIndex,
    'Node',
  )
}

/** Why `id` can't be the id of the edge at `exceptIndex` (or of a new edge, when null); null when it can. */
export function checkEdgeId(d: WorkflowDefinition, id: string, exceptIndex: number | null): IdProblem | null {
  return check(
    d.edges.map((e) => e.id),
    id,
    exceptIndex,
    'Edge',
  )
}
