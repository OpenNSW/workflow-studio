import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { createValidationContext, type ValidationContext } from '@/domain/validation/context'
import { overlayEdits, type ArtifactEdit } from '@/domain/validation/overlay'
import { compareProblems, type Problem } from '@/domain/validation/problem'
import { problemsBehindNode, validateArtifact, type BehindSummary } from '@/domain/validation/validate'

export interface ProblemView {
  problems: Problem[]
  counts: { errors: number; warnings: number }
  /** What lies behind each TASK node of `workflow`, by node index; nodes with nothing behind them are left out. */
  behind: Map<number, BehindSummary>
}

/** Problems kept per artifact object across passes, and the artifacts the last pass edited. */
export interface ProblemCache {
  get(artifact: Artifact): Problem[] | undefined
  set(artifact: Artifact, problems: Problem[]): void
  delete(artifact: Artifact): void
  /** The edits of the last pass; what they changed is stale once they change again. */
  edited: ArtifactRef[]
  /** The context over the saved workspace, which the cache outlives no more than the workspace and its pins. */
  base?: { workspace: Workspace; pins: ReadonlyMap<string, 'macro' | 'task'>; ctx: ValidationContext }
}

export function createProblemCache(): ProblemCache {
  const kept = new WeakMap<Artifact, Problem[]>()
  return {
    get: (a) => kept.get(a),
    set: (a, p) => void kept.set(a, p),
    delete: (a) => void kept.delete(a),
    edited: [],
  }
}

export interface ViewArgs {
  pins: ReadonlyMap<string, 'macro' | 'task'>
  edits: readonly ArtifactEdit[]
  /** The artifacts whose problems are listed; a function gets the context over the edited workspace. */
  scope: readonly ArtifactRef[] | ((ctx: ValidationContext) => readonly ArtifactRef[])
  /** The open workflow, whose TASK nodes get a summary of what lies behind them. */
  workflow?: ArtifactRef
  cache?: ProblemCache
}

const keyOf = (r: ArtifactRef): string => JSON.stringify([r.bundle, r.kind, r.id, r.version])

/** Two links out and in from `refs`, in `ctx`: every artifact whose problems an edit of `refs` can change. */
function reachable(ctx: ValidationContext, refs: readonly ArtifactRef[], into: Map<string, ArtifactRef>): void {
  let frontier = refs
  for (let hop = 0; hop < 2; hop++) {
    const next: ArtifactRef[] = []
    for (const ref of frontier) {
      for (const link of [...ctx.index.outgoing(ref), ...ctx.index.incoming(ref)]) {
        for (const other of [link.from, link.target]) {
          if (other !== null && !into.has(keyOf(other))) {
            into.set(keyOf(other), other)
            next.push(other)
          }
        }
      }
    }
    frontier = next
  }
}

/**
 * Drops the cached problems of every artifact an edit can change: the edited ones, now and in the last pass, and what
 * links to or from them within two links, in the saved and the edited workspace.
 */
function invalidate(
  cache: ProblemCache,
  base: ValidationContext,
  edited: ValidationContext,
  refs: readonly ArtifactRef[],
): void {
  const affected = new Map(refs.map((r) => [keyOf(r), r]))
  reachable(base, refs, affected)
  reachable(edited, refs, affected)
  for (const ref of affected.values()) {
    for (const ws of [base.workspace, edited.workspace]) {
      const artifact = findArtifact(ws, ref)
      if (artifact !== undefined) cache.delete(artifact)
    }
  }
}

/**
 * The problems of `scope` over `ws` with `edits` laid over it, and what lies behind the open workflow's TASK nodes. With a
 * cache, the problems of artifacts the edits can't change are reused.
 */
export function viewProblems(ws: Workspace, args: ViewArgs): ProblemView {
  const { pins, edits, scope, workflow, cache } = args
  const overlay = overlayEdits(ws, edits)
  // The saved workspace's index is built once for as long as the cache lives; with no edits it is the edited one too.
  const kept = cache?.base
  const base =
    kept !== undefined && kept.workspace === ws && kept.pins === pins ? kept.ctx : createValidationContext(ws, { pins })
  if (cache !== undefined) cache.base = { workspace: ws, pins, ctx: base }
  const ctx = overlay === ws ? base : createValidationContext(overlay, { pins })
  if (cache !== undefined) {
    const refs = [...cache.edited, ...edits.map((e) => e.ref)]
    if (refs.length > 0) invalidate(cache, base, ctx, refs)
    cache.edited = edits.map((e) => e.ref)
  }
  const validate = (ref: ArtifactRef): Problem[] => {
    const artifact = findArtifact(overlay, ref)
    if (artifact === undefined) return []
    const known = cache?.get(artifact)
    if (known !== undefined) return known
    const found = validateArtifact(ctx, ref)
    cache?.set(artifact, found)
    return found
  }
  const problems = (typeof scope === 'function' ? scope(ctx) : scope).flatMap(validate).sort(compareProblems)
  const behind = new Map<number, BehindSummary>()
  const open = workflow === undefined ? undefined : findArtifact(overlay, workflow)
  if (workflow !== undefined && open?.model?.kind === 'workflow') {
    open.model.value.nodes.forEach((_, i) => {
      const summary = problemsBehindNode(ctx, workflow, i, validate)
      if (summary !== null) behind.set(i, summary)
    })
  }
  return {
    problems,
    counts: {
      errors: problems.filter((p) => p.severity === 'error').length,
      warnings: problems.filter((p) => p.severity === 'warning').length,
    },
    behind,
  }
}
