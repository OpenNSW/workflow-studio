// Acceptance tests for #21b F28, unit layer: the recent workspaces are kept per viewer in browser storage (newest first,
// up to 5, no duplicates). Only the browser storage API is replaced, to block it.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readRecent, rememberRecent } from '@/app/recentWorkspaces'

const KEY = 'workflow-studio.recent'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('F28 (unit): recent workspaces', () => {
  it('F28: nothing stored reads as an empty list', () => {
    expect(readRecent()).toEqual([])
  })

  it('F28: roots are kept newest first, under one localStorage key', () => {
    rememberRecent('/a')
    rememberRecent('/b')
    expect(readRecent()).toEqual(['/b', '/a'])
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(['/b', '/a'])
  })

  it('F28: opening a root again moves it to the front without a duplicate', () => {
    rememberRecent('/a')
    rememberRecent('/b')
    rememberRecent('/c')
    rememberRecent('/a')
    expect(readRecent()).toEqual(['/a', '/c', '/b'])
  })

  it('F28: at most 5 roots are kept, the newest', () => {
    for (const r of ['/1', '/2', '/3', '/4', '/5', '/6', '/7']) rememberRecent(r)
    expect(readRecent()).toEqual(['/7', '/6', '/5', '/4', '/3'])
  })

  it('F28: stored text that isn’t a list of strings reads as an empty list', () => {
    localStorage.setItem(KEY, '{not json')
    expect(readRecent()).toEqual([])
    localStorage.setItem(KEY, JSON.stringify({ root: '/a' }))
    expect(readRecent()).toEqual([])
  })

  it('F28: with storage blocked, reading gives an empty list and remembering doesn’t throw', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    expect(() => rememberRecent('/a')).not.toThrow()
    expect(readRecent()).toEqual([])
  })
})
