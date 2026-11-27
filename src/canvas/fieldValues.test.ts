import { describe, expect, it } from 'vitest'
import { otherFields, plainValue } from '@/canvas/fieldValues'

describe('plainValue', () => {
  it('keeps a string as it is and writes anything else as one-line JSON', () => {
    expect(plainValue('DIFFERENT_TEMPLATES')).toBe('DIFFERENT_TEMPLATES')
    expect(plainValue({ a: 1 })).toBe('{"a": 1}')
    expect(plainValue(2)).toBe('2')
  })
})

describe('otherFields', () => {
  it('lists the members that are not known, in file order, as one-line JSON', () => {
    expect(otherFields({ id: 'a', lane: 'Trader/CHA', end: { outcome: 'success' } }, ['id'])).toEqual([
      { key: 'lane', json: '"Trader/CHA"' },
      { key: 'end', json: '{"outcome": "success"}' },
    ])
  })

  it('lists nothing when every member is known', () => {
    expect(otherFields({ id: 'a' }, ['id'])).toEqual([])
  })
})
