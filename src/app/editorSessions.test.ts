import { describe, expect, it, vi } from 'vitest'
import { createEditorSessions, type EditorSession } from '@/app/editorSessions'

const session = { baseEtag: 'e' } as EditorSession

describe('createEditorSessions', () => {
  it('keeps one session per path and tells subscribers when one changes', () => {
    const sessions = createEditorSessions()
    const listener = vi.fn()
    const off = sessions.subscribe(listener)
    sessions.set('a', session)
    expect(sessions.get('a')).toBe(session)
    expect(sessions.get('b')).toBeUndefined()
    sessions.drop('a')
    expect(sessions.get('a')).toBeUndefined()
    expect(listener).toHaveBeenCalledTimes(2)
    sessions.drop('a')
    expect(listener).toHaveBeenCalledTimes(2)
    off()
    sessions.set('a', session)
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
