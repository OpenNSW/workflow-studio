import { describe, expect, it } from 'vitest'
import { nextRowId, withCount } from '@/templates/rowIds'

describe('withCount', () => {
  it('keeps the ids it has and appends new ones when the count grows', () => {
    const grown = withCount([4, 5], 4)
    expect(grown.slice(0, 2)).toEqual([4, 5])
    expect(new Set(grown).size).toBe(4)
  })

  it('keeps the first ids when the count shrinks', () => {
    expect(withCount([1, 2, 3], 2)).toEqual([1, 2])
  })

  it('returns the same ids for the same count, and none for zero', () => {
    expect(withCount([1, 2], 2)).toEqual([1, 2])
    expect(withCount([1, 2], 0)).toEqual([])
  })

  it('never hands out an id twice', () => {
    expect(nextRowId()).not.toBe(nextRowId())
  })
})
