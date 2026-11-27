import type { FileWrite, ReadResult, StoreErrorCode } from '@/shared/wire'

export type { ApiErrorBody, FileWrite, OpenResponse, ReadResult, StoreErrorCode } from '@/shared/wire'

/**
 * A batch of writes that a store applies all together or not at all.
 * The paths are distinct and none lies beneath another (`a.json` and `a.json/b.json`); a store throws `bad_request`
 * for a change that breaks this, applying nothing.
 */
export interface Change {
  writes: FileWrite[]
  /** A one-line description, used as the commit message by stores that commit. */
  summary: string
}

export interface ChangeResult {
  files: { path: string; etag: string }[]
  /** The commit a git-backed store made; null for stores without commits. */
  revision: string | null
}

export interface WorkspaceStore {
  /** Top-level directories that hold a `manifest.json`, sorted. */
  listBundles(): Promise<string[]>
  /** One result per path, in order. */
  read(paths: string[]): Promise<ReadResult[]>
  /** Throws a StudioError; `conflict` when any `ifMatch` fails, in which case nothing is applied. */
  applyChange(change: Change): Promise<ChangeResult>
}

export type DomainErrorCode =
  | 'duplicate_artifact'
  | 'invalid_path'
  | 'artifact_has_load_error'
  | 'unknown_artifact'
  | 'invalid_bundle_name'
  | 'unsupported_kind'
  | 'invalid_artifact'
  | 'invalid_value'
  | 'format_config_invalid'
  | 'invalid_layout'

export class StudioError extends Error {
  readonly code: StoreErrorCode | DomainErrorCode
  readonly path: string | undefined

  constructor(code: StoreErrorCode | DomainErrorCode, message: string, path?: string) {
    super(message)
    this.name = 'StudioError'
    this.code = code
    this.path = path
  }
}
