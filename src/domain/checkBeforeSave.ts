import { parseArtifact } from '@/domain/artifacts/parse'
import type { LoadError } from '@/domain/artifacts/types'

/** The checks a file must pass before it is written; null when the text is acceptable. */
export function checkBeforeSave(kind: string, path: string, text: string): LoadError | null {
  const result = parseArtifact(kind, path, text)
  return 'error' in result ? result.error : null
}
