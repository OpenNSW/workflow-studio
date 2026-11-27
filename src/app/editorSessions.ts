import { createContext } from 'react'
import type { LoadedEditorMeta, WorkflowEditorMeta } from '@/domain/editorMeta'
import type { EditHistory } from '@/domain/workflowEdit/history'
import type { SavedBaseline } from '@/domain/workflowEdit/state'

export interface EditorSession {
  history: EditHistory
  saved: SavedBaseline
  meta: WorkflowEditorMeta
  layoutSource: LoadedEditorMeta['source']
  /** Why the layout file couldn't be read when the editor opened; null when it was read or doesn't exist. */
  layoutReadError: string | null
  /** The etag of the workflow source that `saved` matches; every save checks it. */
  baseEtag: string
}

/**
 * One session per workflow path. Every view of that path (the bundle list, a second push, the task view) reads and
 * writes the same one.
 */
export interface EditorSessions {
  get: (path: string) => EditorSession | undefined
  set: (path: string, session: EditorSession) => void
  drop: (path: string) => void
  subscribe: (listener: () => void) => () => void
}

export function createEditorSessions(): EditorSessions {
  const sessions = new Map<string, EditorSession>()
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach((listener) => listener())
  return {
    get: (path) => sessions.get(path),
    set: (path, session) => {
      sessions.set(path, session)
      notify()
    },
    drop: (path) => {
      if (sessions.delete(path)) notify()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export const EditorSessionsContext = createContext<EditorSessions>(createEditorSessions())
