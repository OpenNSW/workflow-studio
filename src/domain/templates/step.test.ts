import { describe, expect, it } from 'vitest'
import { applyUndeclared } from '@/domain/templates/step'

describe('applyUndeclared', () => {
  it('deletes removed members, sets changed ones in place, appends new ones and leaves declared ones', () => {
    const props = { a: 1, x: 1, b: 2, y: 2 }
    const next = applyUndeclared(props, ['a', 'b'], { y: 3, z: 4 })
    expect(Object.entries(next)).toEqual([
      ['a', 1],
      ['b', 2],
      ['y', 3],
      ['z', 4],
    ])
  })

  it('returns the declared members alone when next is empty', () => {
    expect(applyUndeclared({ a: 1, x: 2 }, ['a'], {})).toEqual({ a: 1 })
  })
})
