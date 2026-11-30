import { createContext } from 'react'

export type ThemeChoice = 'light' | 'dark' | 'system'

/** What every header shares: the theme choice, and where the title goes (null when the screen is already home). */
export interface AppChrome {
  theme: ThemeChoice
  onThemeChange: (choice: ThemeChoice) => void
  onHome: (() => void) | null
  /** The Edit toggle of the screen; null when the screen has no view mode (a template editor is always editable). */
  edit: { on: boolean; onToggle: () => void } | null
}

export const AppChromeContext = createContext<AppChrome>({
  theme: 'system',
  onThemeChange: () => {},
  onHome: null,
  edit: null,
})
