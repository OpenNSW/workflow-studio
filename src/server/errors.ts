import type { ApiErrorBody, StoreErrorCode } from '../shared/wire.ts'

const STATUS: Record<StoreErrorCode, number> = {
  bad_request: 400,
  root_not_allowed: 400,
  no_bundles: 400,
  forbidden: 403,
  bad_token: 403,
  outside_workspace: 403,
  path_not_allowed: 403,
  permission_denied: 403,
  not_found: 404,
  no_workspace: 409,
  conflict: 409,
  exists: 409,
  not_empty: 409,
  not_a_directory: 409,
  not_a_file: 409,
  too_large: 413,
  not_utf8: 415,
  disk_full: 507,
  io: 500,
  api_disabled: 503,
  unreachable: 503,
}

/** A failure the API reports to the caller as `{ error: { code, message, path? } }`. */
export class ApiError extends Error {
  readonly code: StoreErrorCode
  readonly path: string | undefined

  constructor(code: StoreErrorCode, message: string, path?: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.path = path
  }

  get status(): number {
    return STATUS[this.code]
  }

  toBody(): ApiErrorBody {
    return {
      error: { code: this.code, message: this.message, ...(this.path === undefined ? {} : { path: this.path }) },
    }
  }
}

/** Maps a Node file system error to the API code the caller sees. */
export function codeForFsError(e: unknown): StoreErrorCode {
  const code = typeof e === 'object' && e !== null && 'code' in e ? e.code : undefined
  switch (code) {
    case 'ENOENT':
    case 'ENOTDIR':
      return 'not_found'
    case 'EACCES':
    case 'EPERM':
    case 'EROFS':
      return 'permission_denied'
    case 'ENOSPC':
    case 'EDQUOT':
      return 'disk_full'
    default:
      return 'io'
  }
}

/** Wraps a Node file system error as an ApiError that names the path. */
export function fsApiError(e: unknown, path: string): ApiError {
  if (e instanceof ApiError) return e
  const code = codeForFsError(e)
  const reason = e instanceof Error ? e.message : String(e)
  return new ApiError(code, `${path}: ${reason}`, path)
}
