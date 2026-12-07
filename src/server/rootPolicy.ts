import type { Stats } from 'node:fs'
import { lstat, mkdir, readdir, realpath, stat } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import type { OpenResponse } from '../shared/wire.ts'
import { ApiError, codeForFsError, fsApiError } from './errors.ts'

export interface RootPolicyOptions {
  /** The realpath of the user's home directory. */
  homeDir: string
  /** The realpath of the studio's own repository. */
  studioRoot: string
}

function isInside(path: string, dir: string): boolean {
  return path === dir || path.startsWith(dir.endsWith(sep) ? dir : dir + sep)
}

async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path)
  } catch (e) {
    // An unreadable or missing entry counts as "nothing here" while walking ancestors.
    const code = codeForFsError(e)
    if (code === 'not_found' || code === 'permission_denied') return null
    throw new ApiError('io', `${path}: ${e instanceof Error ? e.message : String(e)}`, path)
  }
}

async function realpathOf(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch (e) {
    const code = codeForFsError(e)
    if (code === 'not_found') throw new ApiError('not_found', `not found: ${path}`, path)
    if (code === 'permission_denied') throw new ApiError('permission_denied', `permission denied: ${path}`, path)
    throw new ApiError('io', `${path}: ${e instanceof Error ? e.message : String(e)}`, path)
  }
}

/** True when `dir` has a child directory that holds a regular-file `manifest.json`. */
async function hasBundleChild(dir: string): Promise<boolean> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (e) {
    const code = codeForFsError(e)
    if (code === 'not_found' || code === 'permission_denied') return false
    throw new ApiError('io', `${dir}: ${e instanceof Error ? e.message : String(e)}`, dir)
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const manifest = await lstatOrNull(join(dir, entry.name, 'manifest.json'))
    if (manifest?.isFile()) return true
  }
  return false
}

/** The directories from `dir` up to, and not including, `/`, `homeDir` and `homeDir`'s ancestors. */
function* walkUp(dir: string, homeDir: string): Generator<string> {
  let current = dir
  for (;;) {
    if (current === dirname(current) || isInside(homeDir, current)) return
    yield current
    current = dirname(current)
  }
}

/** The reason `dir` is `/`, the home directory or one of its ancestors, or null. */
function homeReason(dir: string, homeDir: string): string | null {
  if (dir === dirname(dir)) return 'it is the file system root'
  if (dir === homeDir) return 'it is your home directory'
  return isInside(homeDir, dir) ? 'it contains your home directory' : null
}

/** The reason a directory may not be a workspace root, or null. */
async function refusalFor(root: string, { homeDir, studioRoot }: RootPolicyOptions): Promise<string | null> {
  const home = homeReason(root, homeDir)
  if (home !== null) return home
  if (root.split(sep).some((s) => s.startsWith('.'))) return 'it is inside a hidden directory'
  if (isInside(root, studioRoot)) return 'it is the studio repository itself'
  for (let dir = root; ; dir = dirname(dir)) {
    const manifest = await lstatOrNull(join(dir, 'manifest.json'))
    if (manifest?.isFile()) return `${dir === root ? 'it is' : 'it is inside'} a bundle (${dir} holds manifest.json)`
    if (dir === dirname(dir)) return null
  }
}

function notAllowed(root: string, reason: string): ApiError {
  return new ApiError('root_not_allowed', `Can't use ${root} as a workspace: ${reason}`, root)
}

/**
 * Turns the path a user typed into the workspace root: the enclosing Git repository, or without one the nearest
 * directory that has bundles as children. `selectedBundle` is the bundle the path points into, if any.
 * The walk only runs `lstat` and `readdir`.
 */
export async function resolveRoot(path: string, options: RootPolicyOptions): Promise<OpenResponse> {
  if (!path.startsWith('/')) throw new ApiError('bad_request', `the path must be absolute: ${path}`, path)
  let start = await realpathOf(path)
  try {
    if (!(await stat(start)).isDirectory()) start = dirname(start)
  } catch (e) {
    throw fsApiError(e, path)
  }
  const atHome = homeReason(start, options.homeDir)
  if (atHome !== null) throw notAllowed(start, atHome)

  let gitRoot: string | null = null
  let bundleRoot: string | null = null
  for (const dir of walkUp(start, options.homeDir)) {
    if (await lstatOrNull(join(dir, '.git'))) {
      gitRoot = dir
      break
    }
    if (bundleRoot === null && (await hasBundleChild(dir))) bundleRoot = dir
  }

  let root: string
  if (gitRoot !== null) {
    if (!(await hasBundleChild(gitRoot))) {
      throw new ApiError('no_bundles', `No bundles at the top of the Git repository ${gitRoot}`, gitRoot)
    }
    root = gitRoot
  } else if (bundleRoot !== null) {
    root = bundleRoot
  } else {
    throw new ApiError('no_bundles', `No bundles at the top of ${start}`, start)
  }

  const refused = await refusalFor(root, options)
  if (refused !== null) throw notAllowed(root, refused)

  const first = relative(root, start).split(sep)[0]
  const bundleManifest = first === '' ? null : await lstatOrNull(join(root, first, 'manifest.json'))
  return { root, selectedBundle: bundleManifest?.isFile() ? first : null }
}

/**
 * Checks that `path` can become a new workspace and creates its directory when it doesn't exist. The parent must
 * exist, and the directory may hold only dot-prefixed entries. No Git repository may contain it.
 */
export async function prepareNewWorkspace(path: string, options: RootPolicyOptions): Promise<OpenResponse> {
  if (!path.startsWith('/')) throw new ApiError('bad_request', `the path must be absolute: ${path}`, path)
  const wanted = resolve(path)
  if (wanted === dirname(wanted)) throw notAllowed(wanted, 'it is the file system root')
  const parent = await realpathOf(dirname(wanted))
  let dir = join(parent, basename(wanted))

  const existing = await lstatOrNull(dir)
  if (existing !== null) dir = await realpathOf(dir)
  const refused = await refusalFor(dir, options)
  if (refused !== null) throw notAllowed(dir, refused)
  if (existing !== null) {
    let entries: string[]
    try {
      if (!(await stat(dir)).isDirectory()) throw new ApiError('not_empty', `${dir} is not a directory`, dir)
      entries = await readdir(dir)
    } catch (e) {
      throw fsApiError(e, dir)
    }
    if (entries.some((name) => !name.startsWith('.'))) throw new ApiError('not_empty', `${dir} is not empty`, dir)
  }
  for (const ancestor of walkUp(dir, options.homeDir)) {
    if (await lstatOrNull(join(ancestor, '.git'))) {
      throw notAllowed(dir, `it is inside the Git repository ${ancestor}`)
    }
  }

  if (existing === null) {
    try {
      await mkdir(dir)
    } catch (e) {
      throw new ApiError(codeForFsError(e), `can't create ${dir}: ${e instanceof Error ? e.message : String(e)}`, dir)
    }
  }
  return { root: dir, selectedBundle: null }
}
