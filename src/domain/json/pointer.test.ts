import { describe, expect, it } from 'vitest'
import { escapePointer } from './pointer'

describe('escapePointer', () => {
  it('leaves a plain token alone', () => {
    expect(escapePointer('service_id')).toBe('service_id')
    expect(escapePointer('')).toBe('')
  })

  it('escapes "/" as ~1 and "~" as ~0', () => {
    expect(escapePointer('a/b')).toBe('a~1b')
    expect(escapePointer('a~b')).toBe('a~0b')
  })

  it('escapes "~" first, so an escaped slash is not escaped twice', () => {
    expect(escapePointer('~/')).toBe('~0~1')
  })
})
