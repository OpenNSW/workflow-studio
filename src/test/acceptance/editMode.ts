// The header's "Edit" toggle (#21b): workflow, task and workspace views open in view mode, and their editing controls
// show only once "Edit" is pressed. Template editor screens have no toggle and are always editable.
import { fireEvent, screen } from '@testing-library/react'

/** The header's "Edit" toggle, or null on a screen without one. */
export function editToggle(): HTMLElement | null {
  return screen.queryByRole('button', { name: 'Edit' })
}

export const isEditing = (): boolean => editToggle()?.getAttribute('aria-pressed') === 'true'

/** Presses "Edit" when the screen has the toggle and it isn't pressed; otherwise does nothing. */
export function turnOnEdit(): void {
  const toggle = editToggle()
  if (toggle !== null && toggle.getAttribute('aria-pressed') !== 'true') fireEvent.click(toggle)
}
