import { StudioError, type Change, type ChangeResult, type WorkspaceStore } from '@/domain/storage'
import {
  MAX_READ_PATHS,
  SESSION_TOKEN_HEADER,
  type ApiErrorBody,
  type OpenResponse,
  type ReadResult,
} from '@/shared/wire'

export interface ApiOptions {
  token: string
  fetchFn?: typeof fetch
}

export type CallApi = <T>(route: string, body: unknown) => Promise<T>

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false
  const error = value.error
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    typeof (error as { message?: unknown }).message === 'string'
  )
}

/** POSTs JSON to the local API with the session token; a failure becomes a StudioError. */
export function createApiCaller({ token, fetchFn }: ApiOptions): CallApi {
  const doFetch = fetchFn ?? ((input, init) => globalThis.fetch(input, init))
  return async <T>(route: string, body: unknown): Promise<T> => {
    let res: Response
    try {
      res = await doFetch(route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [SESSION_TOKEN_HEADER]: token },
        body: JSON.stringify(body),
      })
    } catch {
      throw new StudioError('unreachable', 'Studio server not reachable; start it with pnpm dev')
    }
    let payload: unknown
    try {
      payload = await res.json()
    } catch {
      throw new StudioError('unreachable', `Studio server not reachable; start it with pnpm dev (HTTP ${res.status})`)
    }
    if (!res.ok) {
      if (isErrorBody(payload)) {
        throw new StudioError(payload.error.code, payload.error.message, payload.error.path)
      }
      throw new StudioError('io', `the studio server answered HTTP ${res.status}`)
    }
    return payload as T
  }
}

/**
 * A WorkspaceStore over the local API for one workspace root. When the server doesn't know the root (after a Vite
 * config reload), the root is opened again once and the call retried.
 */
export function createHttpStore(root: string, options: ApiOptions): WorkspaceStore {
  const call = createApiCaller(options)

  async function withRoot<T>(route: string, extra: Record<string, unknown>): Promise<T> {
    try {
      return await call<T>(route, { root, ...extra })
    } catch (e) {
      if (!(e instanceof StudioError) || e.code !== 'no_workspace') throw e
      await call<OpenResponse>('/api/workspace/open', { path: root })
      return call<T>(route, { root, ...extra })
    }
  }

  return {
    async listBundles() {
      return (await withRoot<{ bundles: string[] }>('/api/fs/bundles', {})).bundles
    },

    async listDescriptorFiles() {
      return (await withRoot<{ files: string[] }>('/api/fs/descriptors', {})).files
    },

    async read(paths) {
      const results: ReadResult[] = []
      for (let i = 0; i < paths.length; i += MAX_READ_PATHS) {
        const chunk = paths.slice(i, i + MAX_READ_PATHS)
        results.push(...(await withRoot<{ files: ReadResult[] }>('/api/fs/read', { paths: chunk })).files)
      }
      return results
    },

    applyChange(change: Change): Promise<ChangeResult> {
      return withRoot<ChangeResult>('/api/fs/change', { change })
    },
  }
}
