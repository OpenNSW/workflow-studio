import { StudioError, type WorkspaceStore } from '@/domain/storage'
import { initWorkspace, openWorkspace, type Workspace } from '@/domain/workspace'
import { BUNDLE_NAME_PATTERN } from '@/shared/paths'
import type { OpenResponse } from '@/shared/wire'
import { createApiCaller, createHttpStore, type ApiOptions } from '@/client/httpStore'

export interface OpenedWorkspace {
  root: string
  selectedBundle: string | null
  store: WorkspaceStore
  workspace: Workspace
}

export interface StudioClient {
  /** Opens the workspace that contains `path`. */
  open: (path: string) => Promise<OpenedWorkspace>
  /** Sets up `path` as a new workspace with one empty bundle. */
  create: (path: string, bundle: string) => Promise<OpenedWorkspace>
}

export function createStudioClient(options: ApiOptions = {}): StudioClient {
  const call = createApiCaller(options)
  return {
    async open(path) {
      const { root, selectedBundle } = await call<OpenResponse>('/api/workspace/open', { path })
      const store = createHttpStore(root, options)
      return { root, selectedBundle, store, workspace: await openWorkspace(store) }
    },

    async create(path, bundle) {
      if (!BUNDLE_NAME_PATTERN.test(bundle)) {
        throw new StudioError(
          'invalid_bundle_name',
          `"${bundle}" is not a valid bundle name: use lowercase letters, digits, "_" and "-"`,
        )
      }
      const { root } = await call<OpenResponse>('/api/workspace/create', { path })
      const store = createHttpStore(root, options)
      return { root, selectedBundle: bundle, store, workspace: await initWorkspace(store, bundle) }
    },
  }
}
