import { describe, expect, it } from 'vitest'
import { parseGoDuration } from '@/domain/validation/duration'

describe('parseGoDuration', () => {
  it.each([
    ['0', 0],
    ['+0', 0],
    ['-0', 0],
    ['5s', 5e9],
    ['30m', 30 * 60e9],
    ['1h30m', 5400e9],
    ['1.5h', 5400e9],
    ['.5s', 5e8],
    ['5.s', 5e9],
    ['100ms', 1e8],
    ['1us', 1e3],
    ['1µs', 1e3],
    ['1μs', 1e3],
    ['10ns', 10],
    ['-1m', -60e9],
    ['0s', 0],
    ['2h45m30s', 9930e9],
  ])('reads %s', (text, nanoseconds) => {
    expect(parseGoDuration(text)).toBe(nanoseconds)
  })

  it.each(['', '-', '+', '5', 's', '.s', '1d', '1 s', '1s ', '1.2.3s', 'abc', '1h-5m', '5 minutes', '--1s'])(
    'refuses %j',
    (text) => {
      expect(parseGoDuration(text)).toBeNull()
    },
  )
})
