import type { Artifact, WorkflowDefinition } from '@/domain/artifacts/types'
import { writtenPaths, type PreparedPart } from '@/domain/change'
import { StudioError } from '@/domain/storage'
import { findArtifact } from '@/domain/workspace'

export interface SaveProblem {
  severity: 'error' | 'warning'
  code: string
  message: string
  /** Workspace path of the file the pointer is in. */
  path: string
  pointer: string
}

export interface SaveCheckContext {
  /** The pinned level by workflow path. */
  pins: ReadonlyMap<string, 'macro' | 'task'>
}

export type SaveCheck = (parts: readonly PreparedPart[], ctx: SaveCheckContext) => SaveProblem[]

const error = (code: string, message: string, path: string, pointer: string): SaveProblem => ({
  severity: 'error',
  code,
  message,
  path,
  pointer,
})

function idOf(entry: { id: unknown }): string {
  return typeof entry.id === 'string' ? entry.id : ''
}

function checkIds(
  entries: readonly { id: unknown }[],
  noun: 'Node' | 'Edge',
  list: 'nodes' | 'edges',
  path: string,
): SaveProblem[] {
  const out: SaveProblem[] = []
  const first = new Map<string, number>()
  entries.forEach((entry, i) => {
    const id = idOf(entry)
    const pointer = `/${list}/${i}/id`
    if (id === '') {
      out.push(error(`empty_${noun.toLowerCase()}_id`, `${noun} ${i} has no id`, path, pointer))
      return
    }
    const earlier = first.get(id)
    if (earlier === undefined) first.set(id, i)
    else {
      out.push(
        error(`duplicate_${noun.toLowerCase()}_id`, `${noun}s ${earlier} and ${i} both have id "${id}"`, path, pointer),
      )
    }
  })
  return out
}

function checkWorkflow(d: WorkflowDefinition, path: string): SaveProblem[] {
  const out = [...checkIds(d.nodes, 'Node', 'nodes', path), ...checkIds(d.edges, 'Edge', 'edges', path)]
  const nodeIds = new Set(d.nodes.map(idOf).filter((id) => id !== ''))
  d.edges.forEach((edge, i) => {
    const name = idOf(edge) === '' ? `Edge ${i}` : `Edge "${idOf(edge)}"`
    const ends = [
      ['source_id', 'starts at'],
      ['target_id', 'ends at'],
    ] as const
    for (const [member, verb] of ends) {
      const node = typeof edge[member] === 'string' ? edge[member] : ''
      if (!nodeIds.has(node)) {
        out.push(
          error(
            'missing_endpoint',
            `${name} ${verb} node "${node}", which doesn't exist`,
            path,
            `/edges/${i}/${member}`,
          ),
        )
      }
    }
  })
  const starts = d.nodes.flatMap((n, i) => (n.type === 'START' ? [i] : []))
  if (starts.length === 0) out.push(error('no_start', 'There is no START node', path, '/nodes'))
  else if (starts.length > 1) {
    out.push(
      error(
        'several_starts',
        `There are ${starts.length} START nodes; TNSW uses only the first ("${idOf(d.nodes[starts[0]])}")`,
        path,
        `/nodes/${starts[1]}/type`,
      ),
    )
  }
  return out
}

/** The workflows a part writes, as they are in the last part's workspace. */
function writtenWorkflows(parts: readonly PreparedPart[]): Artifact[] {
  const last = parts[parts.length - 1]
  const found: Artifact[] = []
  for (const part of parts) {
    const refs = part.kind === 'artifact_save' ? [part.ref] : part.kind === 'create' ? part.refs : []
    for (const ref of refs) {
      const artifact = findArtifact(last.workspace, ref)
      if (
        artifact?.model?.kind === 'workflow' &&
        part.writes.some((w) => w.path === artifact.path) &&
        !found.includes(artifact)
      ) {
        found.push(artifact)
      }
    }
  }
  return found
}

/**
 * Every workflow a part writes: node and edge ids, edge endpoints and the START rules, against the last part's
 * workspace.
 */
export const minimumSaveCheck: SaveCheck = (parts) => {
  if (parts.length === 0) return []
  return writtenWorkflows(parts).flatMap((a) =>
    a.model?.kind === 'workflow' ? checkWorkflow(a.model.value, a.path) : [],
  )
}

// TODO(#7): bind TNSW's full rules here: `(parts, ctx) => checkPreparedSave(parts, ctx).problems`.
export const activeSaveCheck: SaveCheck = minimumSaveCheck

export class SaveCheckError extends StudioError {
  readonly problems: SaveProblem[]

  constructor(problems: SaveProblem[]) {
    super('save_check_failed', `Not saved: ${problems.map((p) => p.message).join('; ')}`, problems[0]?.path)
    this.name = 'SaveCheckError'
    this.problems = problems
  }
}

/**
 * Runs the active check. Throws SaveCheckError with the errors in files `parts` write; returns every problem
 * otherwise, so the caller can show the warnings and the problems in files it doesn't write.
 */
export function gateSave(parts: readonly PreparedPart[], ctx: SaveCheckContext): SaveProblem[] {
  const problems = activeSaveCheck(parts, ctx)
  const written = new Set(writtenPaths(parts))
  const blocking = problems.filter((p) => p.severity === 'error' && written.has(p.path))
  if (blocking.length > 0) throw new SaveCheckError(blocking)
  return problems
}
