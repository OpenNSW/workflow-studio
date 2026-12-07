import {
  BUNDLE_NAME_PATTERN,
  DESCRIPTOR_DIR,
  checkReadablePath,
  checkWritablePath,
  isDescriptorPath,
  isListedWorkflow,
  overlappingPaths,
  workflowPathForLayout,
} from '@/shared/paths'
import type { ReadResult } from '@/shared/wire'
import { StudioError, type Change, type ChangeResult, type StoreErrorCode, type WorkspaceStore } from '@/domain/storage'

export interface MemoryStore extends WorkspaceStore {
  /** A snapshot of every file, by workspace-relative path. */
  files(): Record<string, string>
  /** Simulates a change made outside the studio: no checks, not logged. A null text deletes the file. */
  setFile(path: string, text: string | null): void
  /** Every change applied through applyChange, in order. */
  changes(): readonly Change[]
}

export interface MemoryStoreOptions {
  /** Paths that read as the given error. */
  readErrors?: Record<string, { code: StoreErrorCode; message: string }>
}

/** `"sha256:" + hex` of the UTF-8 text. */
export async function etagOf(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  return `"sha256:${hex}"`
}

/** A change that writes a path twice, or a path and a path beneath it, is a `bad_request`. */
function checkDistinctPaths(change: Change): void {
  const clash = overlappingPaths(change.writes.map((w) => w.path))
  if (clash) {
    throw new StudioError('bad_request', `a change must not write ${clash[0]} and ${clash[1]} together`, clash[0])
  }
}

/** An in-memory store. Directories are implicit and symlinks are not modelled. */
export function createMemoryStore(initial: Record<string, string>, options: MemoryStoreOptions = {}): MemoryStore {
  const files = new Map<string, string>(Object.entries(initial))
  const log: Change[] = []

  const hasManifest = (bundle: string): boolean => files.has(`${bundle}/manifest.json`)

  const existsUnder = (dir: string): boolean => {
    const prefix = `${dir}/`
    for (const key of files.keys()) if (key.startsWith(prefix)) return true
    return false
  }

  /**
   * Whether a layout file's workflow exists and is listed in its bundle's manifest. With `change`, both are as the
   * change leaves them.
   */
  function workflowListed(workflow: string, change?: Change): boolean {
    const written = (path: string) => change?.writes.find((w) => w.path === path)
    if (written(workflow) === undefined && !files.has(workflow)) return false
    const manifestPath = `${workflow.split('/')[0]}/manifest.json`
    return isListedWorkflow(written(manifestPath)?.text ?? files.get(manifestPath) ?? null, workflow)
  }

  const unlisted = (workflow: string) => `a layout file needs its workflow listed in the manifest: ${workflow}`

  /** The first write of a change that breaks a rule throws; no write has been applied by then. */
  async function checkWrite(write: Change['writes'][number], change: Change): Promise<void> {
    const { path, ifMatch } = write
    const rule = checkWritablePath(path)
    if (!rule.ok) throw new StudioError(rule.code, rule.message, path)
    const segments = rule.segments
    const bundle = segments[0]

    const startsBundle =
      ifMatch === null && path === `${bundle}/manifest.json` && BUNDLE_NAME_PATTERN.test(bundle) && !existsUnder(bundle)
    if (!hasManifest(bundle) && !startsBundle) {
      throw new StudioError('path_not_allowed', `not inside a bundle: ${path}`, path)
    }

    const workflow = workflowPathForLayout(path)
    if (workflow !== null && !workflowListed(workflow, change)) {
      throw new StudioError('path_not_allowed', unlisted(workflow), path)
    }

    for (let i = 1; i < segments.length; i++) {
      const prefix = segments.slice(0, i).join('/')
      if (files.has(prefix)) throw new StudioError('not_a_directory', `not a directory: ${prefix}`, path)
    }
    if (existsUnder(path)) throw new StudioError('exists', `a directory exists at ${path}`, path)

    const current = files.get(path)
    if (ifMatch === null) {
      if (current !== undefined) throw new StudioError('exists', `file already exists: ${path}`, path)
    } else if (current === undefined || (await etagOf(current)) !== ifMatch) {
      throw new StudioError('conflict', `${path} changed on disk; reload it`, path)
    }
  }

  return {
    listBundles() {
      const bundles = new Set<string>()
      for (const key of files.keys()) {
        const segments = key.split('/')
        if (segments.length === 2 && segments[1] === 'manifest.json') bundles.add(segments[0])
      }
      return Promise.resolve([...bundles].sort())
    },

    listDescriptorFiles() {
      if (files.has(DESCRIPTOR_DIR)) {
        return Promise.reject(
          new StudioError('not_a_directory', `${DESCRIPTOR_DIR} is not a directory`, DESCRIPTOR_DIR),
        )
      }
      return Promise.resolve([...files.keys()].filter(isDescriptorPath).sort())
    },

    async read(paths) {
      const out: ReadResult[] = []
      for (const path of paths) {
        const rule = checkReadablePath(path)
        if (!rule.ok) {
          out.push({ path, ok: false, code: rule.code, message: rule.message })
          continue
        }
        const workflow = workflowPathForLayout(path)
        if (workflow !== null && !workflowListed(workflow)) {
          out.push({ path, ok: false, code: 'path_not_allowed', message: unlisted(workflow) })
          continue
        }
        const injected = options.readErrors?.[path]
        if (injected) {
          out.push({ path, ok: false, code: injected.code, message: injected.message })
          continue
        }
        const text = files.get(path)
        if (text === undefined) {
          out.push({ path, ok: false, code: 'not_found', message: `file not found: ${path}` })
          continue
        }
        out.push({ path, ok: true, text, etag: await etagOf(text) })
      }
      return out
    },

    async applyChange(change): Promise<ChangeResult> {
      checkDistinctPaths(change)
      for (const write of change.writes) await checkWrite(write, change)
      const etags = await Promise.all(change.writes.map((w) => etagOf(w.text)))
      for (const write of change.writes) files.set(write.path, write.text)
      log.push(change)
      return { files: change.writes.map((w, i) => ({ path: w.path, etag: etags[i] })), revision: null }
    },

    files() {
      return Object.fromEntries(files)
    },

    setFile(path, text) {
      if (text === null) files.delete(path)
      else files.set(path, text)
    },

    changes() {
      return log
    },
  }
}
