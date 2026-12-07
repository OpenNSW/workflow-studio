// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { sessionToken } from './sessionToken.ts'

describe('sessionToken', () => {
  it('is 32 random bytes in base64url', () => {
    expect(sessionToken()).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('is the same on every call in one process', () => {
    expect(sessionToken()).toBe(sessionToken())
  })

  it('survives a module reload through globalThis', async () => {
    const first = sessionToken()
    vi.resetModules()
    const reloaded = await import('./sessionToken.ts')
    expect(reloaded.sessionToken()).toBe(first)
  })
})
