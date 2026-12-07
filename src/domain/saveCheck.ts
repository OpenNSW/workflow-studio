import { writtenPaths, type PreparedPart } from '@/domain/change'
import { StudioError } from '@/domain/storage'
import { tnswSaveCheck } from '@/domain/validation/saveGate'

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

/** The check `gateSave` runs. */
export const activeSaveCheck: SaveCheck = tnswSaveCheck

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
