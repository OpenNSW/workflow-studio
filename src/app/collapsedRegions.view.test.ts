import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { readCollapsed, readView, useBlockView, writeCollapsed, writeView } from '@/app/collapsedRegions'

const COLLAPSED = 'workflow-studio.collapsed'
const CHOSEN = 'workflow-studio.view-chosen'
const ROOT = '/ws'
const WF = 'b/w.json'
const KEY = `${ROOT}\u0000${WF}`

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('readView and writeView', () => {
  it('reads null until the viewer chooses, so the canvas picks', () => {
    expect(readView(ROOT, WF)).toBeNull()
  })

  it('keeps a chosen set by block key under the collapsed sets, and reads it back', () => {
    writeView(ROOT, WF, new Set(['lab_result_split', 'a→b']))
    expect([...readView(ROOT, WF)!].sort()).toEqual(['a→b', 'lab_result_split'])
    expect(JSON.parse(localStorage.getItem(COLLAPSED)!)).toEqual({ [KEY]: ['a→b', 'lab_result_split'] })
    expect(localStorage.getItem(CHOSEN)).toBeNull()
  })

  it('keeps "nothing collapsed" as a mark beside the sets, leaving the sets as they were', () => {
    writeView(ROOT, WF, new Set())
    expect(readView(ROOT, WF)).toEqual(new Set())
    expect(localStorage.getItem(COLLAPSED)).toBeNull()
    expect(JSON.parse(localStorage.getItem(CHOSEN)!)).toEqual([KEY])
    writeView(ROOT, WF, new Set(['x']))
    expect(localStorage.getItem(CHOSEN)).toBeNull()
  })

  it('forgets a choice with null', () => {
    writeView(ROOT, WF, new Set())
    writeView(ROOT, WF, null)
    expect(readView(ROOT, WF)).toBeNull()
    writeView(ROOT, WF, new Set(['x']))
    writeView(ROOT, WF, null)
    expect(readView(ROOT, WF)).toBeNull()
    expect(readCollapsed(ROOT, WF).size).toBe(0)
  })

  it('reads a set stored as collapsed regions as a choice', () => {
    writeCollapsed(ROOT, WF, new Set(['lab_result_split']))
    expect([...readView(ROOT, WF)!]).toEqual(['lab_result_split'])
  })

  it('reads a mark that isn’t a list of strings as no choice', () => {
    localStorage.setItem(CHOSEN, '{oops')
    expect(readView(ROOT, WF)).toBeNull()
    localStorage.setItem(CHOSEN, JSON.stringify([1]))
    expect(readView(ROOT, WF)).toBeNull()
  })

  it('with storage blocked, keeps the choice for this page load and throws nothing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    expect(() => writeView(ROOT, 'blocked.json', new Set())).not.toThrow()
    expect(readView(ROOT, 'blocked.json')).toEqual(new Set())
    writeView(ROOT, 'blocked.json', null)
    expect(readView(ROOT, 'blocked.json')).toBeNull()
  })
})

describe('useBlockView', () => {
  it('gives the stored view and remembers the next, and follows a change of workflow', () => {
    const { result, rerender } = renderHook(({ path }) => useBlockView(ROOT, path), { initialProps: { path: WF } })
    expect(result.current[0]).toBeNull()
    act(() => result.current[1](new Set(['a'])))
    expect([...result.current[0]!]).toEqual(['a'])
    expect([...readView(ROOT, WF)!]).toEqual(['a'])
    rerender({ path: 'b/other.json' })
    expect(result.current[0]).toBeNull()
    rerender({ path: WF })
    expect([...result.current[0]!]).toEqual(['a'])
    act(() => result.current[1](null))
    expect(result.current[0]).toBeNull()
  })
})
