import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'workflow-studio.showAllFields'

const listeners = new Set<() => void>()

/** The choice for this page, for when storage is blocked. */
let fallback = false

function read(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'true'
  } catch {
    return fallback
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Shows or hides the empty optional fields of every panel object, and remembers the choice for this viewer. */
export function setShowAllFields(show: boolean): void {
  fallback = show
  try {
    window.localStorage.setItem(STORAGE_KEY, String(show))
  } catch {
    // Blocked storage keeps the choice for this page only.
  }
  for (const listener of listeners) listener()
}

/** Whether panel objects show their empty optional fields: the viewer's last choice, false at first. */
export function useShowAllFields(): boolean {
  return useSyncExternalStore(subscribe, read, () => false)
}
