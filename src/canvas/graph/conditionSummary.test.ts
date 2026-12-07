import { describe, expect, it } from 'vitest'
import { conditionSummary } from '@/canvas/graph/format'

describe('conditionSummary', () => {
  it('reads comparisons as their value', () => {
    expect(conditionSummary("a == 'x'")).toBe('x')
    expect(conditionSummary('a.b == "x y"')).toBe('x y')
    expect(conditionSummary('count == 3')).toBe('3')
    expect(conditionSummary('done == true')).toBe('true')
    expect(conditionSummary("a != 'x'")).toBe('not x')
    expect(conditionSummary('n < 3')).toBe('< 3')
    expect(conditionSummary('n <= 3')).toBe('<= 3')
  })

  it('reads a list test as its items, with nil as none', () => {
    expect(conditionSummary("a in ['x', 'y']")).toBe('x/y')
    expect(conditionSummary('a in [nil]')).toBe('none')
  })

  it('does not split on && or || inside a quote', () => {
    expect(conditionSummary("a == 'x && y'")).toBe('x && y')
    expect(conditionSummary("a == 'x' || b == 'y' && c == 'z'")).toBe('x or y · z')
  })

  it('shortens what it cannot read, and a long summary', () => {
    expect(conditionSummary("size(a) > 2 && b == 'x'")).toBe("size(a) > 2 && b == 'x'")
    expect(conditionSummary("a > 'x'")).toBe("a > 'x'")
    expect(conditionSummary('a in []')).toBe('a in []')
    const long = "a == 'abcdefghijklmnopqrstuvwxyz0123456789'"
    expect(Array.from(conditionSummary(long))).toHaveLength(32)
    expect(conditionSummary('')).toBe('')
  })
})
