import { describe, expect, it } from 'vitest'
import { compareGoStrings } from '@/shared/goStrings'

describe('compareGoStrings', () => {
  it('orders by code point, so upper case sorts before lower case', () => {
    expect(['b', 'B', 'a', '_'].sort(compareGoStrings)).toEqual(['B', '_', 'a', 'b'])
  })

  it('puts a prefix before its extension and equal strings at 0', () => {
    expect(compareGoStrings('ab', 'abc')).toBeLessThan(0)
    expect(compareGoStrings('abc', 'ab')).toBeGreaterThan(0)
    expect(compareGoStrings('ab', 'ab')).toBe(0)
  })

  it('orders an astral character after U+FFFD, as UTF-8 bytes do', () => {
    expect(compareGoStrings('\u{1F600}', '�')).toBeGreaterThan(0)
  })
})
