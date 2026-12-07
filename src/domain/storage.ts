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
