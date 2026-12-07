// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { browserSessionStorage, forgetSessionToken, rememberSessionToken, takeSessionToken } from './sessionToken'

const KEY = 'workflow-studio.token'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  }
}

const loc = (hash: string) => ({ hash, pathname: '/', search: '' })

beforeEach(() => forgetSessionToken())

describe('takeSessionToken', () => {
  it('reads the fragment, stores it, and removes it from the URL while keeping the query', () => {
    const storage = memoryStorage()
    const replace = vi.fn()
    expect(
      takeSessionToken({ hash: '#token=abc_123', pathname: '/app', search: '?workspace=%2Fx' }, storage, replace),
    ).toBe('abc_123')
    expect(storage.data.get(KEY)).toBe('abc_123')
    expect(replace).toHaveBeenCalledWith('/app?workspace=%2Fx')
  })

  it('keeps the token in memory, so a later call without a fragment still has it', () => {
    takeSessionToken(loc('#token=abc'), null, vi.fn())
    expect(takeSessionToken(loc(''), null, vi.fn())).toBe('abc')
  })

  it('falls back to session storage when nothing is in memory or the fragment', () => {
    const replace = vi.fn()
    expect(takeSessionToken(loc(''), memoryStorage({ [KEY]: 'stored' }), replace)).toBe('stored')
    expect(replace).not.toHaveBeenCalled()
  })

  it('returns null without a fragment, memory or storage', () => {
    expect(takeSessionToken(loc(''), memoryStorage(), vi.fn())).toBeNull()
    expect(takeSessionToken(loc(''), null, vi.fn())).toBeNull()
  })

  it('ignores an empty token and other fragment content', () => {
    const replace = vi.fn()
    expect(takeSessionToken(loc('#token='), null, replace)).toBeNull()
    expect(takeSessionToken(loc('#section'), null, replace)).toBeNull()
    expect(replace).not.toHaveBeenCalled()
  })

  it('works when storage throws on write or read', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(takeSessionToken(loc('#token=abc'), blocked, vi.fn())).toBe('abc')
    forgetSessionToken()
    expect(takeSessionToken(loc(''), blocked, vi.fn())).toBeNull()
  })
})

describe('rememberSessionToken', () => {
  it('stores in memory and storage', () => {
    const storage = memoryStorage()
    rememberSessionToken('typed', storage)
    expect(storage.data.get(KEY)).toBe('typed')
    expect(takeSessionToken(loc(''), null, vi.fn())).toBe('typed')
  })
})

describe('browserSessionStorage', () => {
  it('is null where window is unavailable or throws', () => {
    vi.stubGlobal('window', {
      get sessionStorage(): Storage {
        throw new Error('blocked')
      },
    })
    expect(browserSessionStorage()).toBeNull()
    vi.unstubAllGlobals()
  })

  it('returns the window storage', () => {
    const storage = memoryStorage()
    vi.stubGlobal('window', { sessionStorage: storage })
    expect(browserSessionStorage()).toBe(storage)
    vi.unstubAllGlobals()
  })
})
