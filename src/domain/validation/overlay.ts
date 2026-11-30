import { parseArtifact } from '@/domain/artifacts/parse'
import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import { findArtifact, type Workspace } from '@/domain/workspace'

/** A value an editor holds for an artifact, not yet saved. */
export interface ArtifactEdit {
  ref: ArtifactRef
  value: unknown
}

/** `artifact` with `value` as its content: the model and problems, or the load error, of `value` written as JSON. */
function withValue(artifact: Artifact, value: unknown): Artifact {
  const parsed = parseArtifact(artifact.ref.kind, artifact.path, JSON.stringify(value))
  if ('error' in parsed) return { ...artifact, model: null, loadError: parsed.error, problems: [] }
  return { ...artifact, model: parsed.model, loadError: null, problems: parsed.problems }
}

/**
 * For checking only: a workspace in which each edited artifact holds its edited value, read as a file of that kind would
 * be. `source` keeps the saved text, and artifacts that aren't edited are the same objects. It is never written or
 * passed to a prepare function.
 */
export function overlayEdits(ws: Workspace, edits: readonly ArtifactEdit[]): Workspace {
  const replaced = new Map<Artifact, Artifact>()
  for (const edit of edits) {
    const artifact = findArtifact(ws, edit.ref)
    if (artifact !== undefined) replaced.set(artifact, withValue(artifact, edit.value))
  }
  if (replaced.size === 0) return ws
  return {
    ...ws,
    bundles: ws.bundles.map((b) =>
      b.artifacts.some((a) => replaced.has(a)) ? { ...b, artifacts: b.artifacts.map((a) => replaced.get(a) ?? a) } : b,
    ),
  }
}
