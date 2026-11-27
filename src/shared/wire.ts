export const SESSION_TOKEN_HEADER = 'X-Studio-Token'

export type StoreErrorCode =
  | 'not_found'
  | 'not_a_directory'
  | 'outside_workspace'
  | 'path_not_allowed'
  | 'not_a_file'
  | 'not_utf8'
  | 'too_large'
  | 'permission_denied'
  | 'conflict'
  | 'exists'
  | 'disk_full'
  | 'not_empty'
  | 'root_not_allowed'
  | 'no_bundles'
  | 'no_workspace'
  | 'bad_request'
  | 'forbidden'
  | 'bad_token'
  | 'api_disabled'
  | 'io'
  | 'unreachable'

export type ReadResult =
  | { path: string; ok: true; text: string; etag: string }
  | { path: string; ok: false; code: StoreErrorCode; message: string }

export interface FileWrite {
  path: string
  text: string
  /** The etag the file must have, or null when the file must not exist. */
  ifMatch: string | null
}

export interface OpenResponse {
  root: string
  selectedBundle: string | null
}

export interface ApiErrorBody {
  error: { code: StoreErrorCode; message: string; path?: string }
}
