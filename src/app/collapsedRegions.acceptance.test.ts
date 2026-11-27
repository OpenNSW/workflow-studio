// Acceptance tests for #21a, unit layer: which regions a viewer has collapsed, kept per viewer in browser storage and never
// in a file (AT-7's "survives reopening in the same browser"). Only the browser storage API is replaced, to block it.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { readCollapsed, useCollapsedRegions, writeCollapsed } from '@/app/collapsedRegions'

const KEY = 'workflow-studio.collapsed'
const ROOT = '/home/author/one-trade-artifacts'
const WF = 'tnsw/npqs/npqs_workflow.json'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Design: collapsed regions are kept per viewer, by workspace root and workflow path', () => {
  it('a written set is read back, and stored under one localStorage key by "<root>\\0<path>"', () => {
    writeCollapsed(ROOT, WF, new Set(['lab_result_split', 'route_split']))
    expect([...readCollapsed(ROOT, WF)].sort()).toEqual(['lab_result_split', 'route_split'])
    const stored = JSON.parse(localStorage.getItem(KEY)!) as Record<string, string[]>
    expect(Object.keys(stored)).toEqual([`${ROOT}\u0000${WF}`])
    expect([...stored[`${ROOT}\u0000${WF}`]].sort()).toEqual(['lab_result_split', 'route_split'])
  })

  it('another workflow or another root reads nothing', () => {
    writeCollapsed(ROOT, WF, new Set(['lab_result_split']))
    expect(readCollapsed(ROOT, 'tnsw/sltb/sltb_workflow.json').size).toBe(0)
    expect(readCollapsed('/elsewhere', WF).size).toBe(0)
  })

  it('an empty set removes the key; other workflows keep theirs', () => {
    writeCollapsed(ROOT, WF, new Set(['lab_result_split']))
    writeCollapsed(ROOT, 'tnsw/sltb/sltb_workflow.json', new Set(['x']))
    writeCollapsed(ROOT, WF, new Set())
    const stored = JSON.parse(localStorage.getItem(KEY)!) as Record<string, string[]>
    expect(Object.keys(stored)).toEqual([`${ROOT}\u0000tnsw/sltb/sltb_workflow.json`])
  })

  it('stored text that isn’t the expected shape reads as nothing collapsed', () => {
    localStorage.setItem(KEY, '{not json')
    expect(readCollapsed(ROOT, WF).size).toBe(0)
    localStorage.setItem(KEY, JSON.stringify({ [`${ROOT}\u0000${WF}`]: 'lab_result_split' }))
    expect(readCollapsed(ROOT, WF).size).toBe(0)
  })

  it('with storage blocked, a collapse lasts for this page load in memory and nothing throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    expect(() => writeCollapsed(ROOT, 'tnsw/blocked.json', new Set(['s']))).not.toThrow()
    expect([...readCollapsed(ROOT, 'tnsw/blocked.json')]).toEqual(['s'])
  })

  it('useCollapsedRegions gives the stored set and writes the next one', () => {
    writeCollapsed(ROOT, WF, new Set(['route_split']))
    const { result } = renderHook(() => useCollapsedRegions(ROOT, WF))
    expect([...result.current[0]]).toEqual(['route_split'])
    act(() => {
      result.current[1](new Set(['route_split', 'lab_result_split']))
    })
    expect([...result.current[0]].sort()).toEqual(['lab_result_split', 'route_split'])
    expect([...readCollapsed(ROOT, WF)].sort()).toEqual(['lab_result_split', 'route_split'])
  })
})
