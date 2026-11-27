// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { jsonEqual, parseJson, toJsonValue, type JsonValue, type SourceHint } from '@/domain/json/parse'
import { StudioError } from '@/domain/storage'

function ok(text: string): { value: JsonValue; hints: SourceHint } {
  const r = parseJson(text)
  if (!r.ok) throw new Error(`parse failed: ${r.error.message}`)
  return r
}

function err(text: string) {
  const r = parseJson(text)
  if (r.ok) throw new Error('expected a parse error')
  return r.error
}

describe('parseJson errors', () => {
  it('reports the 1-based line and column', () => {
    const e = err('{\n  "a": 1,\n  "b": ]\n}')
    expect(e.code).toBe('invalid_json')
    expect(e.line).toBe(3)
    expect(e.column).toBeGreaterThanOrEqual(8)
  })

  it('reports a truncated document on its last line', () => {
    const e = err('{\n  "a": [\n    1,')
    expect(e.line).toBeGreaterThanOrEqual(2)
    expect(e.line).toBeLessThanOrEqual(3)
  })

  it('refuses an empty document', () => {
    expect(err('').code).toBe('invalid_json')
    expect(err('  \n').code).toBe('invalid_json')
  })

  it('refuses a duplicate key and reports where it is', () => {
    const e = err('{\n  "a": 1,\n  "a": 2\n}')
    expect(e).toMatchObject({ code: 'duplicate_key', line: 3, column: 3 })
    expect(e.message).toContain('"a"')
  })

  it('refuses a duplicate key in a nested object', () => {
    expect(err('{"x": [{"k": 1, "k": 2}]}').code).toBe('duplicate_key')
  })

  it('refuses comments and trailing commas', () => {
    expect(err('{"a": 1 // c\n}').code).toBe('invalid_json')
    expect(err('{"a": 1 /* c */}').code).toBe('invalid_json')
    expect(err('{"a": 1,}').code).toBe('invalid_json')
    expect(err('[1,]').code).toBe('invalid_json')
  })

  it('refuses text after the value', () => {
    expect(err('{} {}').code).toBe('invalid_json')
  })

  it('refuses a leading byte-order mark at 1:1', () => {
    expect(err('﻿{}')).toEqual({
      code: 'invalid_json',
      message: 'file starts with a byte-order mark',
      line: 1,
      column: 1,
    })
  })
})

describe('parseJson values', () => {
  it('parses every JSON type', () => {
    expect(ok('{"a": [1, 2.5, "s", true, false, null, {}], "b": {"c": []}}').value).toEqual({
      a: [1, 2.5, 's', true, false, null, {}],
      b: { c: [] },
    })
  })

  it('parses a scalar document', () => {
    expect(ok('"x"\n').value).toBe('x')
  })

  it('keeps __proto__ as an own key and leaves Object.prototype alone', () => {
    const { value } = ok('{"__proto__": {"polluted": true}, "a": 1}')
    expect(Object.keys(value as object)).toEqual(['__proto__', 'a'])
    expect(Object.hasOwn(value as object, '__proto__')).toBe(true)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.getPrototypeOf(value)).toBe(Object.prototype)
  })

  it('keeps key order, integer-like keys included, as the engine orders them', () => {
    expect(Object.keys(ok('{"b": 1, "a": 2}').value as object)).toEqual(['b', 'a'])
  })
})

describe('parseJson hints', () => {
  it('marks an object broken when a line break follows its brace', () => {
    const { hints } = ok('{\n"a": {"b": 1},\n"c": {\n"d": 1}}')
    if (hints.type !== 'object') throw new Error('object expected')
    expect(hints.broken).toBe(true)
    const a = hints.members.get('a')?.hint
    const c = hints.members.get('c')?.hint
    expect(a?.type === 'object' && a.broken).toBe(false)
    expect(c?.type === 'object' && c.broken).toBe(true)
  })

  it('treats a line break after the first key, not the brace, as inline', () => {
    const { hints } = ok('{"a": 1,\n"b": 2}')
    expect(hints.type === 'object' && hints.broken).toBe(false)
  })

  it('records a blank line after a member or an item', () => {
    const { hints } = ok('{\n  "a": 1,\n\n  "b": [1,\n\n 2,\n3],\n  "c": 3\n}')
    if (hints.type !== 'object') throw new Error('object expected')
    expect(hints.members.get('a')?.blankAfter).toBe(true)
    expect(hints.members.get('b')?.blankAfter).toBe(false)
    const b = hints.members.get('b')?.hint
    if (b?.type !== 'array') throw new Error('array expected')
    expect(b.items.map((i) => i.blankAfter)).toEqual([true, false, false])
  })

  it('treats a line with only spaces as blank and sees CRLF', () => {
    const { hints } = ok('{\r\n  "a": 1,\r\n  \r\n  "b": 2\r\n}')
    expect(hints.type === 'object' && hints.members.get('a')?.blankAfter).toBe(true)
  })

  it('keeps raw tokens and raw keys', () => {
    const { hints } = ok('{"caf\\u00e9": 1.0, "e": 1e3, "s": "\\u0041"}')
    if (hints.type !== 'object') throw new Error('object expected')
    expect(hints.members.get('café')?.keyRaw).toBe('"caf\\u00e9"')
    expect(hints.members.get('café')?.hint).toEqual({ type: 'scalar', raw: '1.0', value: 1 })
    expect(hints.members.get('e')?.hint).toMatchObject({ raw: '1e3', value: 1000 })
    expect(hints.members.get('s')?.hint).toMatchObject({ raw: '"\\u0041"', value: 'A' })
  })

  it('treats an empty object as inline', () => {
    expect(ok('{\n}').hints).toMatchObject({ type: 'object', broken: false })
  })
})

describe('toJsonValue', () => {
  it('drops undefined members', () => {
    expect(toJsonValue({ a: 1, b: undefined, c: { d: undefined } })).toEqual({ a: 1, c: {} })
  })

  it('refuses an undefined item, NaN, Infinity, a Date, a function and a bigint', () => {
    for (const bad of [[1, undefined], NaN, Infinity, new Date(), () => 1, 1n, Symbol('s'), new Map()]) {
      expect(() => toJsonValue(bad)).toThrow(StudioError)
    }
  })

  it('names the pointer of the bad value', () => {
    expect(() => toJsonValue({ a: [1, { b: NaN }] })).toThrow('/a/1/b')
    expect(() => toJsonValue(NaN)).toThrow('the value itself')
    expect(() => toJsonValue({ 'a/b': new Date() })).toThrow('/a~1b')
  })

  it('refuses a circular value', () => {
    const a: Record<string, unknown> = {}
    a.self = a
    expect(() => toJsonValue(a)).toThrow('circular')
  })

  it('accepts a shared (non-circular) value twice', () => {
    const shared = { x: 1 }
    expect(toJsonValue({ a: shared, b: shared })).toEqual({ a: { x: 1 }, b: { x: 1 } })
  })

  it('keeps __proto__ as an own key', () => {
    const v = toJsonValue(JSON.parse('{"__proto__": {"a": 1}}')) as object
    expect(Object.hasOwn(v, '__proto__')).toBe(true)
    expect(Object.getPrototypeOf(v)).toBe(Object.prototype)
  })

  it('reports invalid_value', () => {
    expect(() => toJsonValue(NaN)).toThrow(expect.objectContaining({ code: 'invalid_value' }))
  })
})

describe('jsonEqual', () => {
  it('compares deeply and ignores key order', () => {
    expect(jsonEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true)
  })

  it('tells apart values, types, lengths and keys', () => {
    expect(jsonEqual({ a: 1 }, { a: 2 })).toBe(false)
    expect(jsonEqual({ a: 1 }, { b: 1 })).toBe(false)
    expect(jsonEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false)
    expect(jsonEqual([1, 2], [1])).toBe(false)
    expect(jsonEqual([1], { 0: 1 })).toBe(false)
    expect(jsonEqual(null, {})).toBe(false)
    expect(jsonEqual('1', 1)).toBe(false)
    expect(jsonEqual([], [])).toBe(true)
  })

  it('does not take an inherited key as present', () => {
    expect(jsonEqual({ a: 1, b: 1 }, { a: 1, toString: 1 })).toBe(false)
  })
})
