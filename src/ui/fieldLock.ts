import { createContext, useContext } from 'react'

/**
 * Set by a screen that shows fields it won't change: text fields are then read-only (selectable) and every other control
 * is disabled. A control that must keep working, such as a preview's state picker, doesn't read it.
 */
export const FieldLockContext = createContext(false)

/** Whether the fields here are locked. */
export function useFieldsLocked(): boolean {
  return useContext(FieldLockContext)
}
