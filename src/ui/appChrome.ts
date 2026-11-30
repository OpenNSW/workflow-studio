import { createContext } from 'react'

export type ThemeChoice = 'light' | 'dark' | 'system'

/** What every header shares: the theme choice, and where the title goes (null when the screen is already home). */
export interface AppChrome {
  theme: ThemeChoice
  onThemeChange: (choice: ThemeChoice) => void
  onHome: (() => void) | null
  /** The Edit toggle of the screen; null where there is nothing to edit, as on the start screen. */
  edit: { on: boolean; onToggle: () => void } | null
}

export const AppChromeContext = createContext<AppChrome>({
  theme: 'system',
  onThemeChange: () => {},
  onHome: null,
  edit: null,
})
