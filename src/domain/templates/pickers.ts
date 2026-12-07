import { isJsonObject } from '@/domain/artifacts/parse'
import type { ArtifactKind, GenericShape } from '@/domain/artifacts/types'
import type { JsonValue } from '@/domain/json/parse'
import type { XRef } from '@/domain/plugins/descriptor'
import type { Workspace } from '@/domain/workspace'

export interface Choice {
  id: string
  path: string
  loads: boolean
}

/**
 * One choice per id of `kind` in `bundle`, in manifest order. With `shapes`, only generic templates that loaded with one
 * of those shapes.
 */
export function artifactChoices(
  ws: Workspace,
  bundle: string,
  kind: ArtifactKind,
  shapes?: readonly GenericShape[],
): Choice[] {
  const found = ws.bundles.find((b) => b.name === bundle)
  const seen = new Set<string>()
  const out: Choice[] = []
  for (const artifact of found?.artifacts ?? []) {
    if (artifact.ref.kind !== kind || artifact.ref.id === '' || seen.has(artifact.ref.id)) continue
    if (shapes !== undefined) {
      const model = artifact.model
      if (model?.kind !== 'generic_template' || !shapes.includes(model.shape)) continue
    }
    seen.add(artifact.ref.id)
    out.push({ id: artifact.ref.id, path: artifact.path, loads: artifact.loadError === null })
  }
  return out
}

/**
 * The choices for a descriptor field's `xRef`: the bundle is the literal, the value of the sibling field it names, or the
 * step's own bundle.
 */
export function xRefChoices(ws: Workspace, stepBundle: string, xRef: XRef, siblings: JsonValue): Choice[] {
  let bundle = stepBundle
  if (xRef.bundle !== null && 'literal' in xRef.bundle) bundle = xRef.bundle.literal
  else if (xRef.bundle !== null) {
    const named = isJsonObject(siblings) ? siblings[xRef.bundle.field] : undefined
    if (typeof named !== 'string' || named === '') return []
    bundle = named
  }
  return artifactChoices(ws, bundle, xRef.kind)
}
