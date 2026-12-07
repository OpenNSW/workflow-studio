import type { Change, ChangeResult, ReadResult, StoreErrorCode } from '@/shared/wire'

export type {
  ApiErrorBody,
  Change,
  ChangeResult,
  FileWrite,
  OpenResponse,
  ReadResult,
  StoreErrorCode,
} from '@/shared/wire'

/**
 * An etag is never the string `pending`. A store that runs a hook as part of a change (a git commit, say) runs it
 * inside its one-change-at-a-time queue, never as a wrapper around `applyChange`.
 */
export interface WorkspaceStore {
  /** Top-level directories that hold a `manifest.json`, sorted. */
  listBundles(): Promise<string[]>
  /**
   * `plugins/<name>.json` for each entry directly in the workspace's `plugins` directory whose path passes
   * `isDescriptorPath`, sorted by code unit. `[]` when `plugins` doesn't exist. Throws `not_a_directory` when it exists
   * but isn't a directory.
   */
  listDescriptorFiles(): Promise<string[]>
  /** One result per path, in order. */
  read(paths: string[]): Promise<ReadResult[]>
  /**
   * Throws a StudioError; `conflict` when any `ifMatch` fails, in which case nothing is applied. A layout file's
   * workflow is checked as the change leaves it: the workflow file and a manifest that lists it may be written by the
   * same change. Every other rule is checked against the workspace before the change.
   */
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
  | 'regions_read_only'
  | 'repeated_path'
  | 'unchained_parts'
  | 'unsettled_workspace'
  | 'save_check_failed'
  | 'layout_unreadable'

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
