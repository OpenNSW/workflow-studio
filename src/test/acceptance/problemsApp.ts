// Helpers for #7's problems acceptance tests (ui layer). They build on canvasApp.tsx and editorApp.ts: the app over a
// memory store holding a fixture, wrapped by spyStore so every applyChange is recorded; only the StudioClient is faked.
//
// The UI contract these helpers drive (the approved design, "Markers and panel"):
// - ProblemsButton, in #5's "Workflow editing" toolbar: reads "No problems", "1 error" or "1 error, 2 warnings", and
//   carries `aria-expanded` and `aria-controls` (the panel's id).
// - ProblemsPanel: `<section aria-label="Problems">`; each problem a `<button>` named
//   "Error|Warning: <message> — <path>, node `x`|edge `x`|<pointer>", errors first.
// - Markers: an element with problems has `aria-describedby` naming a hidden description that holds the messages.
import { expect } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { textOf, type User } from './canvasApp'
import { toolbar } from './editorApp'

/** The toolbar's problems button: the one toggle with `aria-controls` reading a problem count. */
export function problemsButton(): HTMLElement {
  const buttons = within(toolbar())
    .queryAllByRole('button')
    .filter(
      (b) =>
        b.hasAttribute('aria-expanded') &&
        /no problems|\d+ (error|warning)/i.test(textOf(b) || (b.getAttribute('aria-label') ?? '')),
    )
  expect(buttons, 'one problems button in the toolbar').toHaveLength(1)
  return buttons[0]
}

/** The problems button's accessible name, e.g. "1 error". */
export function problemsCount(): string {
  const b = problemsButton()
  return (b.getAttribute('aria-label') ?? textOf(b)).trim()
}

export function queryProblemsPanel(): HTMLElement | null {
  return screen.queryByRole('region', { name: 'Problems' })
}

/** Opens the problems panel with its toolbar button (if it isn't open) and returns it. */
export async function openProblems(user: User): Promise<HTMLElement> {
  const button = await waitFor(() => problemsButton(), { timeout: 3000 })
  if (button.getAttribute('aria-expanded') !== 'true') await user.click(button)
  const panel = await screen.findByRole('region', { name: 'Problems' }, { timeout: 3000 })
  expect(button.getAttribute('aria-controls')).toBe(panel.id)
  return panel
}

/** The panel's problem buttons, in order. */
export function problemButtons(panel: HTMLElement): HTMLElement[] {
  return within(panel).queryAllByRole('button', { name: /^(Error|Warning):/ })
}

/** The accessible names of the panel's problem buttons. */
export function problemNames(panel: HTMLElement): string[] {
  return problemButtons(panel).map((b) => (b.getAttribute('aria-label') ?? textOf(b)).trim())
}

/** The text of every `role="alert"` region, joined. */
export function alertText(): string {
  return screen
    .queryAllByRole('alert')
    .map((a) => textOf(a))
    .join(' ')
}
