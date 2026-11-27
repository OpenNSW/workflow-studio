import type { StoreErrorCode } from './wire'

export const ARTIFACT_FILE_EXTENSIONS = ['.json', '.gohtml', '.html', '.md'] as const
export const LAYOUT_DIR = '.layout'
export const LAYOUT_EXTENSION = '.layout'
export const BUNDLE_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]*$/

/** The read-only path of the workspace's Prettier config. */
export const PRETTIERRC = '.prettierrc'

export type PathRuleResult =
  | { ok: true; segments: string[] }
  | { ok: false; code: Extract<StoreErrorCode, 'outside_workspace' | 'path_not_allowed'>; message: string }

function outside(path: string, why: string): PathRuleResult {
  return { ok: false, code: 'outside_workspace', message: `path is outside the workspace (${why}): ${path}` }
}

/** A path is a POSIX relative path made of non-empty segments, none of them `.` or `..`. */
export function checkPathShape(path: string): PathRuleResult {
  if (path === '') return outside(path, 'empty')
  if (path.startsWith('/')) return outside(path, 'absolute')
  if (path.includes('\\')) return outside(path, 'backslash')
  if (path.includes('\0')) return outside(path, 'NUL')
  const segments = path.split('/')
  for (const s of segments) {
    if (s === '') return outside(path, 'empty segment')
    if (s === '.' || s === '..') return outside(path, `"${s}" segment`)
  }
  return { ok: true, segments }
}

/** True when the last segment of `name` ends in one of ARTIFACT_FILE_EXTENSIONS. */
export function isArtifactFileName(name: string): boolean {
  const last = name.slice(name.lastIndexOf('/') + 1)
  return ARTIFACT_FILE_EXTENSIONS.some((ext) => last.endsWith(ext))
}

/** `b/x/workflow.json` maps to `b/x/.layout/workflow.layout`; null unless the path is a `.json` file inside a directory. */
export function layoutPathFor(workflowPath: string): string | null {
  const shape = checkPathShape(workflowPath)
  if (!shape.ok || shape.segments.length < 2) return null
  const name = shape.segments[shape.segments.length - 1]
  if (!name.endsWith('.json') || name.startsWith('.')) return null
  const base = name.slice(0, -'.json'.length)
  if (base === '') return null
  const dir = shape.segments.slice(0, -1)
  return [...dir, LAYOUT_DIR, base + LAYOUT_EXTENSION].join('/')
}

/** The inverse of layoutPathFor; null unless the path is `<b>/<d…>/.layout/<n>.layout`. */
export function workflowPathForLayout(layoutPath: string): string | null {
  const shape = checkPathShape(layoutPath)
  if (!shape.ok) return null
  const segs = shape.segments
  if (segs.length < 3) return null
  if (segs[segs.length - 2] !== LAYOUT_DIR) return null
  const name = segs[segs.length - 1]
  if (!name.endsWith(LAYOUT_EXTENSION) || name.startsWith('.')) return null
  const base = name.slice(0, -LAYOUT_EXTENSION.length)
  if (base === '') return null
  return [...segs.slice(0, -2), base + '.json'].join('/')
}

/** A path the studio may write: inside a bundle, no dot segment except a layout path, and an artifact file type. */
export function checkWritablePath(path: string): PathRuleResult {
  const shape = checkPathShape(path)
  if (!shape.ok) return shape
  const notAllowed = (message: string): PathRuleResult => ({ ok: false, code: 'path_not_allowed', message })
  if (shape.segments.length < 2) return notAllowed(`path must be inside a bundle: ${path}`)
  const isLayout = workflowPathForLayout(path) !== null
  if (!isLayout) {
    if (shape.segments.some((s) => s.startsWith('.'))) return notAllowed(`path has a dot segment: ${path}`)
    if (!isArtifactFileName(path)) {
      return notAllowed(`only .json, .gohtml, .html, .md and .layout files can be written: ${path}`)
    }
  } else if (shape.segments.slice(0, -2).some((s) => s.startsWith('.'))) {
    return notAllowed(`path has a dot segment: ${path}`)
  }
  return shape
}

/** checkWritablePath, plus the exact path `.prettierrc`. */
export function checkReadablePath(path: string): PathRuleResult {
  if (path === PRETTIERRC) return { ok: true, segments: [PRETTIERRC] }
  return checkWritablePath(path)
}

/**
 * The first pair of paths in a change where one equals the other or lies beneath it (`a.json` and `a.json/b.json`),
 * or null when they are all distinct.
 */
export function overlappingPaths(paths: readonly string[]): [string, string] | null {
  for (const [i, path] of paths.entries()) {
    for (const other of paths.slice(i + 1)) {
      if (path === other || other.startsWith(`${path}/`) || path.startsWith(`${other}/`)) return [path, other]
    }
  }
  return null
}
