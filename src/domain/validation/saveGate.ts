import type { ArtifactRef } from '@/domain/artifacts/types'
import { writtenPaths, type PreparedPart } from '@/domain/change'
import { parseEditorMeta } from '@/domain/editorMeta'
import type { SaveCheck } from '@/domain/saveCheck'
import { createValidationContext, type ValidationOptions } from '@/domain/validation/context'
import type { Problem } from '@/domain/validation/problem'
import { problemFor } from '@/domain/validation/rules'
import { validateArtifact } from '@/domain/validation/validate'
import { workflowPathForLayout } from '@/shared/paths'

export interface SaveGate {
  /** The paths whose artifacts were checked: what the parts write, except layout files and manifests. */
  checked: string[]
  problems: Problem[]
  /** The errors among `problems`; each is in a file the parts write. */
  blocking: Problem[]
}

const MANIFEST = /^[^/]+\/manifest\.json$/

/** The pins a save checks against: `base`, replaced for each workflow whose layout the parts write by that layout's level. */
function pinsOf(parts: readonly PreparedPart[], base: ValidationOptions['pins']): Map<string, 'macro' | 'task'> {
  const pins = new Map(base ?? [])
  for (const part of parts) {
    if (part.kind !== 'layout_save') continue
    const level = parseEditorMeta(part.text)?.level
    if (level === undefined) pins.delete(part.workflowPath)
    else pins.set(part.workflowPath, level)
  }
  return pins
}

function checkedPaths(parts: readonly PreparedPart[]): string[] {
  return writtenPaths(parts).filter((p) => workflowPathForLayout(p) === null && !MANIFEST.test(p))
}

/**
 * Validates every artifact the parts write, in the last part's workspace: the exact text about to be written. Layout
 * files and manifests are not checked, so a layout-only save has nothing to check.
 */
export function checkPreparedSave(parts: readonly PreparedPart[], options: ValidationOptions = {}): SaveGate {
  const checked = checkedPaths(parts)
  const last = parts.at(-1)
  if (last === undefined || checked.length === 0) return { checked, problems: [], blocking: [] }
  const ctx = createValidationContext(last.workspace, { pins: pinsOf(parts, options.pins) })
  const problems: Problem[] = []
  for (const bundle of ctx.workspace.bundles) {
    for (const artifact of bundle.artifacts) {
      if (checked.includes(artifact.path)) problems.push(...validateArtifact(ctx, artifact.ref))
    }
  }
  return { checked, problems, blocking: problems.filter((p) => p.severity === 'error') }
}

/** The ref a save problem about `path` carries when no artifact could be read. */
function refOfPath(path: string): ArtifactRef {
  return { bundle: path.split('/')[0], kind: '', id: path, version: '' }
}

/**
 * The save check #5's `gateSave` runs: every problem in the files a save writes. A check that throws is one error on the
 * first written file, so the save is refused; with nothing checked, a throw returns nothing.
 */
export const tnswSaveCheck: SaveCheck = (parts, ctx) => {
  const [first] = checkedPaths(parts)
  try {
    return checkPreparedSave(parts, { pins: ctx.pins }).problems
  } catch (e) {
    if (first === undefined) return []
    const message = e instanceof Error ? e.message : String(e)
    return [
      problemFor({ ref: refOfPath(first), path: first }, 'check_failed', `Couldn’t check before saving: ${message}`, {
        pointer: '',
      }),
    ]
  }
}
