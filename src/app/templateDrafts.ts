import { createContext } from 'react'
import type { JsonParseError, JsonValue } from '@/domain/json/parse'

/** What a template editor holds for one artifact: the value being edited, and the JSON fields whose text doesn't parse. */
export interface TemplateDraftState {
  draft: JsonValue
  jsonErrors: ReadonlyMap<string, JsonParseError>
}

/**
 * The unsaved drafts of the template editors, by artifact path. They live above the views, so a draft survives its editor
 * unmounting (a panel tab switch, a view pushed and popped) and is dropped only when it is saved, reverted or discarded.
 */
export interface TemplateDrafts {
  get: (path: string) => TemplateDraftState | undefined
  set: (path: string, state: TemplateDraftState) => void
  drop: (path: string) => void
}

export function createTemplateDrafts(): TemplateDrafts {
  const drafts = new Map<string, TemplateDraftState>()
  return {
    get: (path) => drafts.get(path),
    set: (path, state) => {
      drafts.set(path, state)
    },
    drop: (path) => {
      drafts.delete(path)
    },
  }
}

/** Without a provider nothing is kept, so a draft lives and dies with its editor. */
const KEEPS_NOTHING: TemplateDrafts = { get: () => undefined, set: () => {}, drop: () => {} }

export const TemplateDraftsContext = createContext<TemplateDrafts>(KEEPS_NOTHING)
