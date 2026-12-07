const STORAGE_KEY = 'workflow-studio.recent'
const MAX_RECENT = 5

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

/** The workspace roots this viewer opened, newest first; empty when storage holds nothing usable. */
export function readRecent(): string[] {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(STORAGE_KEY)
  } catch {
    // Blocked storage holds no roots.
    return []
  }
  if (raw === null) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return isStringList(parsed) ? parsed.slice(0, MAX_RECENT) : []
  } catch {
    // Text that isn't JSON holds no roots.
    return []
  }
}

/** Puts `root` first in the list, without a duplicate, keeping the newest five. */
export function rememberRecent(root: string): void {
  const next = [root, ...readRecent().filter((r) => r !== root)].slice(0, MAX_RECENT)
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Blocked or full storage: nothing is remembered.
  }
}
