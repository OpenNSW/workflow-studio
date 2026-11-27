import { createContext } from 'react'

/**
 * Lets the focused field with an uncommitted draft hand its commit to the editor, so Ctrl/Cmd+S commits it before it
 * saves. The editor provides it; a field registers while it holds a changed draft and clears the registration after.
 */
/** Why a field refused its text. */
export interface Refusal {
  message: string
}

export interface FieldCommitApi {
  /** `refused`: the draft was already refused, so a save has nothing it could commit. */
  register(commit: (() => Refusal | null) | null, refused?: boolean): void
}

export const FieldCommitContext = createContext<FieldCommitApi | null>(null)
