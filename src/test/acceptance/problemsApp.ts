// Helpers for #7's problems acceptance tests (ui layer). They build on canvasApp.tsx, editorApp.ts and panelApp.ts: the
// app over a memory store holding a fixture, wrapped by spyStore so every applyChange is recorded; only the StudioClient
// is faked.
//
// The UI contract these helpers drive (the approved design, "Markers and panel", in #21a's shell):
// - ProblemsButton, in #5's "Workflow editing" toolbar: reads "No problems", "1 error" or "1 error, 2 warnings", and
//   selects the side panel's "Problems" tab.
// - The "Problems" tab holds ProblemsPanel, `<section aria-label="Problems">`; each problem a `<button>` named
//   "Error|Warning: <message> — <path>, node `x`|edge `x`|<pointer>", errors first.
// - Markers: an element with problems has `aria-describedby` naming a hidden description that holds the messages.
import { expect } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { textOf, type User } from './canvasApp'
import { toolbar } from './editorApp'
import { isSelectedTab, queryPanelTab } from './panelApp'

const nameOf = (b: HTMLElement): string => (b.getAttribute('aria-label') ?? textOf(b)).trim()

/** The toolbar's problems button: the one button whose name is a problem count. */
export function problemsButton(): HTMLElement {
  const buttons = within(toolbar())
    .queryAllByRole('button')
    .filter((b) => /^(no problems|\d+ (errors?|warnings?)(, \d+ warnings?)?)$/i.test(nameOf(b)))
  expect(buttons, 'one problems button in the toolbar').toHaveLength(1)
  return buttons[0]
}

/** The problems button's accessible name, e.g. "1 error". */
export function problemsCount(): string {
  return nameOf(problemsButton())
}

/** True while the side panel's "Problems" tab is the selected one. */
export function problemsTabSelected(): boolean {
  const tab = queryPanelTab('Problems')
  return tab !== null && isSelectedTab(tab)
}

/**
 * The problems panel. When the "Problems" tab isn't selected, activates the toolbar's problems button (which selects
 * it) and checks that it did.
 */
export async function openProblems(user: User): Promise<HTMLElement> {
  const button = await waitFor(() => problemsButton(), { timeout: 3000 })
  if (!problemsTabSelected()) await user.click(button)
  await waitFor(() => expect(problemsTabSelected(), 'the Problems tab is selected').toBe(true))
  return screen.findByRole('region', { name: 'Problems' }, { timeout: 3000 })
}

/** The panel's problem buttons, in order. */
export function problemButtons(panel: HTMLElement): HTMLElement[] {
  return within(panel).queryAllByRole('button', { name: /^(Error|Warning):/ })
}

/** The accessible names of the panel's problem buttons. */
export function problemNames(panel: HTMLElement): string[] {
  return problemButtons(panel).map(nameOf)
}

/** The text of every `role="alert"` region, joined. */
export function alertText(): string {
  return screen
    .queryAllByRole('alert')
    .map((a) => textOf(a))
    .join(' ')
}
