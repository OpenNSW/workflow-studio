import { describe, expect, it, vi } from 'vitest'
import type { PreparedPart } from '@/domain/change'
import { SaveCheckError, gateSave, minimumSaveCheck } from '@/domain/saveCheck'

describe('minimumSaveCheck', () => {
  it('finds nothing in no parts', () => {
    expect(minimumSaveCheck([], { pins: new Map() })).toEqual([])
  })
})

describe('gateSave', () => {
  it('SaveCheckError joins the messages and carries the problems', () => {
    const problems = [
      { severity: 'error' as const, code: 'x', message: 'one', path: 'a.json', pointer: '/' },
      { severity: 'error' as const, code: 'y', message: 'two', path: 'a.json', pointer: '/' },
    ]
    const error = new SaveCheckError(problems)
    expect(error.message).toBe('Not saved: one; two')
    expect(error.code).toBe('save_check_failed')
    expect(error.path).toBe('a.json')
    expect(error.problems).toBe(problems)
  })

  it('is not asked to block on parts that write nothing', () => {
    const spy = vi.fn()
    expect(gateSave([] as PreparedPart[], { pins: new Map() })).toEqual([])
    spy()
  })
})
