import { useState } from 'react'

const STORAGE_KEY = 'workflow-studio.collapsed'

/** What this page load has written, for when browser storage is blocked. */
const mirror = new Map<string, ReadonlySet<string>>()

const keyOf = (root: string, workflowPath: string): string => `${root}\u0000${workflowPath}`

type StoredMap = Record<string, string[]>

function isStoredMap(value: unknown): value is StoredMap {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => Array.isArray(v) && v.every((s) => typeof s === 'string'))
  )
}

/** The stored map, empty when the text isn't one; null when storage can't be read. */
function readStore(): StoredMap | null {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(STORAGE_KEY)
  } catch {
    // Blocked storage: the in-memory mirror stands in.
    return null
  }
  if (raw === null) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return isStoredMap(parsed) ? parsed : {}
  } catch {
    // Text that isn't JSON holds no collapsed regions.
    return {}
  }
}

/** The split ids of the regions this viewer collapsed in a workflow, kept per workspace root and workflow path. */
export function readCollapsed(root: string, workflowPath: string): ReadonlySet<string> {
  const key = keyOf(root, workflowPath)
  const stored = readStore()
  if (stored === null) return mirror.get(key) ?? new Set()
  return new Set(Object.hasOwn(stored, key) ? stored[key] : [])
}

/** Remembers the collapsed regions of a workflow; an empty set forgets them. Nothing is written to a workspace file. */
export function writeCollapsed(root: string, workflowPath: string, splits: ReadonlySet<string>): void {
  const key = keyOf(root, workflowPath)
  if (splits.size === 0) mirror.delete(key)
  else mirror.set(key, new Set(splits))
  const stored = readStore()
  if (stored === null) return
  const next: StoredMap = { ...stored }
  if (splits.size === 0) delete next[key]
  else next[key] = [...splits].sort()
  try {
    if (Object.keys(next).length === 0) window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Blocked or full storage: the mirror keeps the set for this page.
  }
}

/** The collapsed regions of a workflow and a setter that remembers the next set. */
export function useCollapsedRegions(
  root: string,
  workflowPath: string,
): [ReadonlySet<string>, (next: ReadonlySet<string>) => void] {
  const key = keyOf(root, workflowPath)
  const [state, setState] = useState(() => ({ key, set: readCollapsed(root, workflowPath) }))
  if (state.key !== key) setState({ key, set: readCollapsed(root, workflowPath) })
  const set = state.key === key ? state.set : readCollapsed(root, workflowPath)
  return [
    set,
    (next) => {
      writeCollapsed(root, workflowPath, next)
      setState({ key, set: new Set(next) })
    },
  ]
}
