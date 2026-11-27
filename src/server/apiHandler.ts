import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { MAX_READ_PATHS, type Change, type FileWrite } from '../shared/wire.ts'
import { ApiError } from './errors.ts'
import { createFsStore, DEFAULT_MAX_FILE_BYTES, type FsStore } from './fsStore.ts'
import { checkRequest, type PeerInfo } from './requestGuard.ts'
import { prepareNewWorkspace, resolveRoot } from './rootPolicy.ts'

export type { PeerInfo } from './requestGuard.ts'

export interface ApiHandlerOptions {
  studioRoot: string
  sessionToken: string
  /** The home directory; the user's own by default. */
  homeDir?: string
  maxFileBytes?: number
}

/** The largest request body the API accepts. */
export const MAX_BODY_BYTES = 64 * 1024 * 1024
const MAX_WRITES = 1000

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function field(body: Record<string, unknown>, name: string): string {
  const value = body[name]
  if (typeof value !== 'string' || value === '')
    throw new ApiError('bad_request', `"${name}" must be a non-empty string`)
  return value
}

function parseWrite(value: unknown): FileWrite {
  if (!isRecord(value)) throw new ApiError('bad_request', 'each write must be an object')
  const { path, text, ifMatch } = value
  if (typeof path !== 'string') throw new ApiError('bad_request', 'a write needs a string "path"')
  if (typeof text !== 'string') throw new ApiError('bad_request', `the write to ${path} needs a string "text"`, path)
  if (ifMatch !== null && typeof ifMatch !== 'string') {
    throw new ApiError('bad_request', `the write to ${path} needs "ifMatch" as a string or null`, path)
  }
  return { path, text, ifMatch }
}

function parseChange(value: unknown): Change {
  if (!isRecord(value) || !Array.isArray(value.writes) || typeof value.summary !== 'string') {
    throw new ApiError('bad_request', '"change" needs "writes" and a string "summary"')
  }
  if (value.writes.length > MAX_WRITES) throw new ApiError('bad_request', `at most ${MAX_WRITES} writes per change`)
  return { writes: (value.writes as unknown[]).map(parseWrite), summary: value.summary }
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get('content-length') ?? '0')
  if (declared > MAX_BODY_BYTES) throw new ApiError('too_large', 'the request body is too large')
  const text = await req.text()
  if (text.length > MAX_BODY_BYTES) throw new ApiError('too_large', 'the request body is too large')
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    throw new ApiError('bad_request', 'the request body is not valid JSON')
  }
  if (!isRecord(body)) throw new ApiError('bad_request', 'the request body must be a JSON object')
  return body
}

function realpathOr(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    // A home directory that doesn't exist can't contain a workspace; the path stays as given.
    return path
  }
}

/**
 * The local file API: `(Request, peer) => Response`. The guard runs first; the workspace roots that `open` and
 * `create` accept form the allowlist every `/api/fs/*` call is checked against.
 */
export function createApiHandler(options: ApiHandlerOptions): (req: Request, peer: PeerInfo) => Promise<Response> {
  const homeDir = realpathOr(options.homeDir ?? homedir())
  const policy = { homeDir, studioRoot: options.studioRoot }
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES
  const roots = new Set<string>()
  const stores = new Map<string, FsStore>()

  function storeFor(body: Record<string, unknown>): FsStore {
    const root = field(body, 'root')
    if (!roots.has(root)) throw new ApiError('no_workspace', `${root} is not an open workspace; open it first`, root)
    let store = stores.get(root)
    if (store === undefined) {
      store = createFsStore(root, { maxFileBytes })
      stores.set(root, store)
    }
    return store
  }

  async function route(pathname: string, body: Record<string, unknown>): Promise<unknown> {
    switch (pathname) {
      case '/api/workspace/open': {
        const opened = await resolveRoot(field(body, 'path'), policy)
        roots.add(opened.root)
        return opened
      }
      case '/api/workspace/create': {
        const created = await prepareNewWorkspace(field(body, 'path'), policy)
        roots.add(created.root)
        return created
      }
      case '/api/fs/bundles':
        return { bundles: await storeFor(body).listBundles() }
      case '/api/fs/descriptors':
        return { files: await storeFor(body).listDescriptorFiles() }
      case '/api/fs/read': {
        const store = storeFor(body)
        const paths = body.paths
        if (!Array.isArray(paths) || paths.some((p) => typeof p !== 'string')) {
          throw new ApiError('bad_request', '"paths" must be an array of strings')
        }
        if (paths.length > MAX_READ_PATHS) throw new ApiError('bad_request', `at most ${MAX_READ_PATHS} paths per read`)
        return { files: await store.read(paths as string[]) }
      }
      case '/api/fs/change': {
        const store = storeFor(body)
        return store.applyChange(parseChange(body.change))
      }
      default:
        throw new ApiError('bad_request', `unknown API route ${pathname}`)
    }
  }

  return async (req, peer) => {
    const refused = checkRequest(req, peer, options.sessionToken)
    if (refused) return json(refused.status, new ApiError(refused.code, refused.message).toBody())
    try {
      const body = await readBody(req)
      return json(200, await route(new URL(req.url).pathname, body))
    } catch (e) {
      if (e instanceof ApiError) return json(e.status, e.toBody())
      console.error('studio: unexpected API failure', e)
      return json(500, new ApiError('io', 'unexpected failure in the studio server').toBody())
    }
  }
}
