import { isJsonObject, parseArtifact } from '@/domain/artifacts/parse'
import type { LoadError } from '@/domain/artifacts/types'

/** The checks a file must pass before it is written; null when the text is acceptable. */
export function checkBeforeSave(kind: string, path: string, text: string): LoadError | null {
  const result = parseArtifact(kind, path, text)
  return 'error' in result ? result.error : null
}

const ID_KINDS: readonly string[] = ['workflow', 'task_template', 'subtask_template', 'generic_template']

/**
 * A warning when the file's `id` differs from its manifest row's `id`; null otherwise.
 * TNSW finds an artifact by its row id and checks only that a workflow, task template or step template has some `id`,
 * so a mismatch loads but leaves the file and the manifest disagreeing. A generic template may have no `id`.
 */
export function idMismatchWarning(kind: string, rowId: string, value: unknown): string | null {
  if (!ID_KINDS.includes(kind) || !isJsonObject(value) || typeof value.id !== 'string') return null
  if (value.id === rowId) return null
  return `the file's id "${value.id}" differs from its manifest row id "${rowId}"`
}
