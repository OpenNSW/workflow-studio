export const SESSION_TOKEN_HEADER = 'X-Studio-Token'

/** The most paths one `/api/fs/read` request may name. */
export const MAX_READ_PATHS = 5000

export const STORE_ERROR_CODES = [
  'not_found',
  'not_a_directory',
  'outside_workspace',
  'path_not_allowed',
  'not_a_file',
  'not_utf8',
  'too_large',
  'permission_denied',
  'conflict',
  'exists',
  'disk_full',
  'not_empty',
  'root_not_allowed',
  'no_bundles',
  'no_workspace',
  'bad_request',
  'forbidden',
  'bad_token',
  'api_disabled',
  'io',
  'unreachable',
] as const

export type StoreErrorCode = (typeof STORE_ERROR_CODES)[number]

export function isStoreErrorCode(code: string): code is StoreErrorCode {
  return (STORE_ERROR_CODES as readonly string[]).includes(code)
}

export type ReadResult =
  | { path: string; ok: true; text: string; etag: string }
  | { path: string; ok: false; code: StoreErrorCode; message: string }

export interface FileWrite {
  path: string
  text: string
  /** The etag the file must have, or null when the file must not exist. */
  ifMatch: string | null
}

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

export interface OpenResponse {
  root: string
  selectedBundle: string | null
}

export interface ApiErrorBody {
  error: { code: StoreErrorCode; message: string; path?: string }
}
