import { useCallback, useEffect, useState } from 'react'
import type { ThemeChoice } from '@/ui/appChrome'

export type { ThemeChoice }

/**
 * Where the choice is stored. The inline script in index.html reads the same key, and the same System rule, to set the
 * theme before the first paint; change them together (`theme.test.ts` checks the key).
 */
export const STORAGE_KEY = 'workflow-studio.theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

function isChoice(value: unknown): value is ThemeChoice {
  return value === 'light' || value === 'dark' || value === 'system'
}

/** The stored choice; System when nothing valid is stored. */
export function readThemeChoice(): ThemeChoice {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored === null) return 'system'
    return isChoice(stored) ? stored : 'system'
  } catch {
    // Blocked storage holds no choice.
    return 'system'
  }
}

/** Remembers the choice for this viewer; a blocked storage keeps it for this page only, in the hook's state. */
export function writeThemeChoice(choice: ThemeChoice): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // Blocked or full storage: the hook's state keeps the choice for this page.
  }
}

/** The appearance a choice shows; only System follows the OS. */
export function resolveAppearance(choice: ThemeChoice, prefersDark: boolean): 'light' | 'dark' {
  if (choice === 'system') return prefersDark ? 'dark' : 'light'
  return choice
}

/** The OS's dark-scheme query, or null where the browser has no `matchMedia` (the OS then counts as light). */
function darkQuery(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null
}

/**
 * The viewer's theme choice and the appearance it shows. The appearance is written to the page root as the class `dark`
 * or `light` and as `color-scheme`, which Radix's `inherit` appearance, its portals and native scrollbars follow.
 */
export function useAppearance(): {
  choice: ThemeChoice
  setChoice(choice: ThemeChoice): void
  appearance: 'light' | 'dark'
} {
  const [choice, setChoiceState] = useState<ThemeChoice>(readThemeChoice)
  const [prefersDark, setPrefersDark] = useState(() => darkQuery()?.matches ?? false)
  useEffect(() => {
    const query = darkQuery()
    if (query === null || choice !== 'system') return
    const onChange = (event: MediaQueryListEvent) => setPrefersDark(event.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [choice])
  const appearance = resolveAppearance(choice, prefersDark)
  useEffect(() => {
    const root = document.documentElement
    root.classList.remove(appearance === 'dark' ? 'light' : 'dark')
    root.classList.add(appearance)
    root.style.colorScheme = appearance
  }, [appearance])
  const setChoice = useCallback((next: ThemeChoice) => {
    writeThemeChoice(next)
    setPrefersDark(darkQuery()?.matches ?? false)
    setChoiceState(next)
  }, [])
  return { choice, setChoice, appearance }
}
