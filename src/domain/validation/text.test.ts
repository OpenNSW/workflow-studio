import { describe, expect, it } from 'vitest'
import { lastSegment, plural, text } from '@/domain/validation/text'
import { GATEWAY_TYPES, NODE_TYPES, isOneOf } from '@/domain/workflowGateways'

describe('text', () => {
  it('is the string, or empty for anything else', () => {
    expect(text('a')).toBe('a')
    expect([text(null), text(undefined), text(3), text({})]).toEqual(['', '', '', ''])
  })
})

describe('lastSegment', () => {
  it('unescapes the last pointer segment and names the root', () => {
    expect(lastSegment('/nodes/3/timer/duration')).toBe('duration')
    expect(lastSegment('/sections/a~1b~0c')).toBe('a/b~c')
    expect(lastSegment('')).toBe('the file')
  })
})

describe('plural', () => {
  it('adds an s except for one', () => {
    expect([plural(1, 'error'), plural(0, 'error'), plural(2, 'warning')]).toEqual([
      '1 error',
      '0 errors',
      '2 warnings',
    ])
  })
})

describe('the shared type lists', () => {
  it('list the node and gateway types TNSW runs, and guard a value', () => {
    expect(NODE_TYPES).toContain('SPLIT_TASK')
    expect(GATEWAY_TYPES).toHaveLength(6)
    expect(isOneOf(NODE_TYPES, 'TASK')).toBe(true)
    expect(isOneOf(NODE_TYPES, 'WAIT')).toBe(false)
    expect(isOneOf(GATEWAY_TYPES, undefined)).toBe(false)
  })
})
