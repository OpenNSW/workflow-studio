import type { Stats } from 'node:fs'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import {
  BUNDLE_NAME_PATTERN,
  checkReadablePath,
  checkWritablePath,
  isListedWorkflow,
  workflowPathForLayout,
  workspaceLevelFile,
} from '../shared/paths.ts'
import type { Change, FileWrite } from '../shared/wire.ts'
import { ApiError, codeForFsError } from './errors.ts'
import { DEFAULT_MAX_FILE_BYTES, readBytes } from './safeRead.ts'

function isInside(path: string, dir: string): boolean {
  return path === dir || path.startsWith(dir + sep)
}

function outside(path: string, why: string): ApiError {
  return new ApiError('outside_workspace', `path is outside the workspace (${why}): ${path}`, path)
}

function notAllowed(path: string, message: string): ApiError {
  return new ApiError('path_not_allowed', message, path)
}

/** The realpath of `abs`, or null when it, or a directory above it, doesn't exist. */
async function realpathOrNull(abs: string): Promise<string | null> {
  try {
    return await realpath(abs)
  } catch (e) {
    if (codeForFsError(e) === 'not_found') return null
    throw new ApiError(codeForFsError(e), `${abs}: ${e instanceof Error ? e.message : String(e)}`)
  }
}

async function lstatOrNull(abs: string): Promise<Stats | null> {
  try {
    return await lstat(abs)
  } catch (e) {
    if (codeForFsError(e) === 'not_found') return null
    throw new ApiError(codeForFsError(e), `${abs}: ${e instanceof Error ? e.message : String(e)}`)
  }
}

/** A bundle is a real top-level directory of the root that holds a regular-file `manifest.json`. */
async function requireBundle(root: string, bundle: string, path: string): Promise<void> {
  const dir = join(root, bundle)
  const manifest = await lstatOrNull(join(dir, 'manifest.json'))
  const real = manifest?.isFile() ? await realpathOrNull(dir) : null
  if (real === null) throw notAllowed(path, `not inside a bundle: ${path}`)
  if (!isInside(real, root)) throw outside(path, 'the bundle is a symlink')
  if (real !== dir) throw notAllowed(path, `not inside a bundle: ${path}`)
}

async function isMissingOrEmptyDir(dir: string): Promise<boolean> {
  const info = await lstatOrNull(dir)
  if (info === null) return true
  return info.isDirectory() && (await readdir(dir)).length === 0
}

/**
 * A layout file is allowed only beside a workflow that exists and is listed in its bundle's manifest. With `change`, the
 * workflow and manifest are as the change leaves them: its writes win over the disk.
 */
async function requireListedWorkflow(
  root: string,
  workflowPath: string,
  layoutPath: string,
  change?: Change,
): Promise<void> {
  const bundle = workflowPath.split('/')[0]
  const manifestPath = `${bundle}/manifest.json`
  const written = (path: string) => change?.writes.find((w) => w.path === path)
  const exists = written(workflowPath) !== undefined || (await lstatOrNull(join(root, workflowPath)))?.isFile() === true
  const manifestWrite = written(manifestPath)
  const manifestText = !exists ? null : manifestWrite ? manifestWrite.text : await manifestOnDisk(root, bundle)
  if (!exists || !isListedWorkflow(manifestText, workflowPath)) {
    throw notAllowed(layoutPath, `a layout file needs its workflow listed in the manifest: ${workflowPath}`)
  }
}

async function manifestOnDisk(root: string, bundle: string): Promise<string | null> {
  try {
    return new TextDecoder().decode(
      await readBytes(join(root, bundle, 'manifest.json'), `${bundle}/manifest.json`, DEFAULT_MAX_FILE_BYTES),
    )
  } catch {
    return null
  }
}

/**
 * A workspace-level file needs no bundle, but its parent directory must be the real directory of that name under the
 * root, not a symlink. A missing directory passes; opening the file reports `not_found`. Opening the file itself
 * refuses a symlink.
 */
async function requireRealParent(root: string, path: string): Promise<void> {
  const parent = path.split('/').slice(0, -1).join('/')
  if (parent === '') return
  const dir = join(root, parent)
  const real = await realpathOrNull(dir)
  if (real === null || real === dir) return
  throw !isInside(real, root)
    ? outside(path, 'a symlink leads out')
    : notAllowed(path, `${parent} is a symlink: ${path}`)
}

/**
 * Checks a path for reading and returns its absolute form. The string rules apply to the requested path and again to
 * the realpath it resolves to, which must stay inside the root and in the same bundle. A missing file passes; opening
 * it reports `not_found`.
 */
export async function checkReadPath(root: string, path: string): Promise<string> {
  const rule = checkReadablePath(path)
  if (!rule.ok) throw new ApiError(rule.code, rule.message, path)
  const abs = join(root, path)
  if (workspaceLevelFile(path)) {
    await requireRealParent(root, path)
    return abs
  }
  const bundle = rule.segments[0]
  await requireBundle(root, bundle, path)

  const workflow = workflowPathForLayout(path)
  if (workflow !== null) await requireListedWorkflow(root, workflow, path)

  const real = await realpathOrNull(abs)
  if (real === null) return abs
  if (!isInside(real, root)) throw outside(path, 'a symlink leads out')
  const rel = relative(root, real).split(sep).join('/')
  const resolved = checkReadablePath(rel)
  if (!resolved.ok || resolved.segments[0] !== bundle || (workflow !== null && rel !== path)) {
    throw notAllowed(path, `path resolves to a file the studio doesn't use: ${path}`)
  }
  return abs
}

/**
 * Checks one write and returns its absolute path. A write needs a writable path, a bundle (or the start of one), a
 * listed workflow for a layout file (as `change` leaves it, when given), and no symlink on the way to the target.
 */
export async function checkWriteTarget(root: string, write: FileWrite, change?: Change): Promise<string> {
  const { path, ifMatch } = write
  const rule = checkWritablePath(path)
  if (!rule.ok) throw new ApiError(rule.code, rule.message, path)
  const bundle = rule.segments[0]
  const abs = join(root, path)

  const startsBundle =
    ifMatch === null &&
    path === `${bundle}/manifest.json` &&
    BUNDLE_NAME_PATTERN.test(bundle) &&
    (await isMissingOrEmptyDir(join(root, bundle)))
  if (!startsBundle) await requireBundle(root, bundle, path)

  const workflow = workflowPathForLayout(path)
  if (workflow !== null) await requireListedWorkflow(root, workflow, path, change)

  const target = await lstatOrNull(abs)
  if (target?.isSymbolicLink()) {
    const real = await realpathOrNull(abs)
    throw real !== null && !isInside(real, root)
      ? outside(path, 'a symlink leads out')
      : notAllowed(path, `${path} is a symlink`)
  }

  let ancestor = abs
  let real = await realpathOrNull(ancestor)
  while (real === null) {
    ancestor = join(ancestor, '..')
    real = await realpathOrNull(ancestor)
  }
  if (!isInside(real, root)) throw outside(path, 'a symlink leads out')
  if (real !== ancestor) throw notAllowed(path, `${path} passes through a symlink`)
  return abs
}
