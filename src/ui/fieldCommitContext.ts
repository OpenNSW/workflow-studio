import { createContext } from 'react'

/**
 * Lets the focused field with an uncommitted draft hand its commit to the editor, so Ctrl/Cmd+S commits it before it
 * saves. The editor provides it; a field registers while it holds a changed draft and clears the registration after.
 */
export interface FieldCommitApi {
  register(commit: (() => void) | null): void
}

export const FieldCommitContext = createContext<FieldCommitApi | null>(null)
