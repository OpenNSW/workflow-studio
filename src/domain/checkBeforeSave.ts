import { rulesFor } from '@/domain/artifacts/kinds'
import { isJsonObject, parseArtifact } from '@/domain/artifacts/parse'
import type { ArtifactWarning, LoadError } from '@/domain/artifacts/types'

/**
 * The checks a file must pass before it is written; null when the text is acceptable. A parse error, or the first
 * problem core's parse step would refuse, is returned as an `invalid_artifact` error that names the path and pointer.
 */
export function checkBeforeSave(kind: string, path: string, text: string): LoadError | null {
  const result = parseArtifact(kind, path, text)
  if ('error' in result) return result.error
  const [first] = result.problems
  if (first === undefined) return null
  return { code: 'invalid_artifact', message: `${path}: ${first.pointer} ${first.message}` }
}

/**
 * An `id_mismatch` warning when the file's `id` differs from its manifest row's `id`; null otherwise.
 * TNSW finds an artifact by its row id and checks only that a workflow, task template or step template has some `id`,
 * so a mismatch loads but leaves the file and the manifest disagreeing. A generic template may have no `id`.
 */
export function idMismatchWarning(kind: string, rowId: string, value: unknown): ArtifactWarning | null {
  if (!rulesFor(kind)?.rowIdWarning || !isJsonObject(value) || typeof value.id !== 'string') return null
  if (value.id === rowId) return null
  return {
    code: 'id_mismatch',
    message: `the file's id "${value.id}" differs from its manifest row id "${rowId}"`,
    pointer: '/id',
  }
}
