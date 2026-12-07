import { describe, expect, it } from 'vitest'
import { constraintsOf, schemaRows, showJson } from '@/workspace/pluginRows'

describe('schemaRows', () => {
  it('lists members depth first with their depth and required flag', () => {
    const rows = schemaRows({
      type: 'object',
      required: ['a', 'ghost'],
      properties: [
        {
          name: 'a',
          schema: { type: 'array', items: { type: 'object', properties: [{ name: 'p', schema: { type: 'string' } }] } },
        },
        { name: 'b', schema: { type: 'object', additionalProperties: { type: 'string' } } },
      ],
    })
    expect(rows.map((r) => [r.name, r.depth, r.required])).toEqual([
      ['a', 0, true],
      ['[]', 1, false],
      ['p', 2, false],
      ['b', 0, false],
      ['*', 1, false],
      ['ghost', 0, true],
    ])
  })

  it('is empty for a schema without members', () => {
    expect(schemaRows({ type: 'object' })).toEqual([])
  })
})

describe('constraintsOf', () => {
  it('describes enum, limits and references', () => {
    expect(constraintsOf({ enum: ['a', 1], minLength: 1, minItems: 2 })).toEqual([
      'one of "a", 1',
      'min length 1',
      'min items 2',
    ])
    expect(constraintsOf({ xRef: { kind: 'workflow', bundle: null } })).toEqual(['refers to a workflow'])
    expect(constraintsOf({ xRef: { kind: 'workflow', bundle: { literal: 'npqs' } } })).toEqual([
      'refers to a workflow in npqs',
    ])
    expect(constraintsOf({ xRef: { kind: 'workflow', bundle: { field: 'svc' } } })[0]).toContain('svc')
    expect(constraintsOf({})).toEqual([])
  })
})

describe('showJson', () => {
  it('writes a value on one line', () => {
    expect(showJson({ a: [1, 'x'] })).toBe('{"a":[1,"x"]}')
  })
})
