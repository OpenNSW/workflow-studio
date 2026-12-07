import { describe, expect, it } from 'vitest'
import { edgeAccessibleName, jsonPreview, nodeAccessibleName, routePath, shortenCondition } from '@/canvas/graph/format'

describe('accessible names', () => {
  it('joins type and id, naming what is missing', () => {
    expect(nodeAccessibleName({ type: 'TASK', id: 'a' })).toBe('TASK a')
    expect(nodeAccessibleName({ type: '', id: '' })).toBe('(no type) (no id)')
    expect(edgeAccessibleName({ id: 'e1' })).toBe('edge e1')
    expect(edgeAccessibleName({ id: '' })).toBe('edge (no id)')
  })
})

describe('shortenCondition', () => {
  it('keeps a short condition whole and cuts a long one with an ellipsis', () => {
    expect(shortenCondition('a == 1')).toBe('a == 1')
    expect(shortenCondition('x'.repeat(64))).toBe('x'.repeat(64))
    const cut = shortenCondition('x'.repeat(65))
    expect(Array.from(cut)).toHaveLength(64)
    expect(cut.endsWith('…')).toBe(true)
  })

  it('does not split an astral character', () => {
    expect(shortenCondition('\u{1F600}'.repeat(10), 5)).toBe(`${'\u{1F600}'.repeat(4)}…`)
  })
})

describe('jsonPreview', () => {
  it('writes one line with ": " and ", " separators', () => {
    expect(jsonPreview({ outcome: 'success', n: [1, 2], nested: { a: null } })).toBe(
      '{"outcome": "success", "n": [1, 2], "nested": {"a": null}}',
    )
  })

  it('writes scalars and empty containers', () => {
    expect(jsonPreview('Trader/CHA')).toBe('"Trader/CHA"')
    expect(jsonPreview(3)).toBe('3')
    expect(jsonPreview(true)).toBe('true')
    expect(jsonPreview(null)).toBe('null')
    expect(jsonPreview({})).toBe('{}')
    expect(jsonPreview([])).toBe('[]')
    expect(jsonPreview(undefined)).toBe('null')
  })
})

describe('routePath', () => {
  it('starts with M at the first point', () => {
    expect(
      routePath([
        { x: 10, y: 20 },
        { x: 110, y: 20 },
      ]),
    ).toBe('M10 20 L110 20')
  })

  it('rounds each corner by the radius, or by half the shorter side', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]
    expect(routePath(points, 8)).toBe('M0 0 L92 0 Q100 0 100 8 L100 100')
    expect(routePath([points[0], { x: 4, y: 0 }, { x: 4, y: 50 }], 8)).toBe('M0 0 L2 0 Q4 0 4 2 L4 50')
  })

  it('handles no points and repeated points', () => {
    expect(routePath([])).toBe('')
    expect(
      routePath([
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 5, y: 0 },
      ]),
    ).toBe('M0 0 L0 0 L5 0')
  })
})
