// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@/domain/json/parse'
import { checkValue, readPropertySchema, type InputPresence } from '@/domain/plugins/schema'
import { SINCE } from '@/domain/plugins/since'

const V10 = { major: 1, minor: 0 }
const read = (raw: JsonValue, version = V10, since = SINCE) =>
  readPropertySchema(raw, '/properties', 'plugins/X.json', version, since)
const check = (raw: JsonValue, value: JsonValue, inputs?: InputPresence) =>
  checkValue(read(raw).schema, value, '/plugin_properties', inputs)
const codes = (problems: { code: string; pointer: string }[]) => problems.map((p) => [p.code, p.pointer])

describe('readPropertySchema', () => {
  it('reads every keyword of the subset, keeping property order', () => {
    const { schema, warnings } = read({
      type: 'object',
      required: ['b'],
      properties: {
        b: {
          type: 'string',
          minLength: 2,
          title: 'B',
          description: 'd',
          default: 'x',
          'x-prefill': 'y',
          enum: ['xx', 'yy'],
        },
        a: { type: 'array', minItems: 1, items: { type: 'string', 'x-ref': { kind: 'workflow', bundle: '${b}' } } },
      },
      additionalProperties: true,
    })
    expect(warnings).toEqual([])
    expect(schema.properties?.map((p) => p.name)).toEqual(['b', 'a'])
    expect(schema.required).toEqual(['b'])
    expect(schema.properties?.[0].schema).toMatchObject({ minLength: 2, default: 'x', prefill: 'y', title: 'B' })
    expect(schema.properties?.[1].schema).toMatchObject({
      minItems: 1,
      items: { xRef: { kind: 'workflow', bundle: { field: 'b' } } },
    })
    expect(schema.additionalProperties).toEqual({})
  })

  it('reads a literal bundle and no bundle', () => {
    const { schema } = read({
      type: 'object',
      properties: {
        a: { type: 'string', 'x-ref': { kind: 'workflow', bundle: 'npqs' } },
        b: { type: 'string', 'x-ref': { kind: 'html_template' } },
      },
    })
    expect(schema.properties?.[0].schema.xRef?.bundle).toEqual({ literal: 'npqs' })
    expect(schema.properties?.[1].schema.xRef?.bundle).toBeNull()
  })

  it('warns once for an unknown keyword and ignores it, with the keyword and pointer', () => {
    const { schema, warnings } = read({ type: 'object', properties: { path: { type: 'string', pattern: '^/' } } })
    expect(warnings).toEqual([
      expect.objectContaining({
        code: 'unsupported_keyword',
        keyword: 'pattern',
        path: 'plugins/X.json',
        pointer: '/properties/properties/path/pattern',
      }),
    ])
    expect(schema.properties?.[0].schema).toEqual({ type: 'string' })
  })

  it.each([
    ['type list', { type: ['string', 'null'] }, 'type'],
    ['unknown type', { type: 'null' }, 'type'],
    ['additionalProperties false', { additionalProperties: false }, 'additionalProperties'],
    ['empty enum', { enum: [] }, 'enum'],
    ['minLength on a non-string', { type: 'number', minLength: 1 }, 'minLength'],
    ['minLength without a type', { minLength: 1 }, 'minLength'],
    ['negative minLength', { type: 'string', minLength: -1 }, 'minLength'],
    ['fractional minItems', { type: 'array', minItems: 1.5 }, 'minItems'],
    ['minItems on a string', { type: 'string', minItems: 1 }, 'minItems'],
    ['non-string title', { title: 3 }, 'title'],
    ['required not strings', { required: [1] }, 'required'],
    ['properties not an object', { properties: [] }, 'properties'],
    ['items not an object', { items: 'x' }, 'items'],
  ])('ignores a bad keyword value with one warning: %s', (_name, raw, keyword) => {
    const { warnings } = read(raw)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatchObject({ code: 'unsupported_keyword', keyword })
  })

  it('reads a member that is not an object as an unconstrained schema, with a warning', () => {
    const { schema, warnings } = read({ type: 'object', properties: { a: 5 } })
    expect(schema.properties).toEqual([{ name: 'a', schema: {} }])
    expect(warnings).toHaveLength(1)
  })

  it('drops an x-ref whole for an unknown kind, an unknown member, a bad bundle or a non-string schema', () => {
    const refs: JsonValue[] = [
      { kind: 'nope' },
      { kind: 'workflow', weight: 1 },
      { kind: 'workflow', bundle: '' },
      { kind: 'workflow', bundle: 3 },
      'workflow',
    ]
    for (const ref of refs) {
      const { schema, warnings } = read({ type: 'object', properties: { a: { type: 'string', 'x-ref': ref } } })
      expect(schema.properties?.[0].schema.xRef, JSON.stringify(ref)).toBeUndefined()
      expect(warnings, JSON.stringify(ref)).toHaveLength(1)
    }
    const { schema, warnings } = read({
      type: 'object',
      properties: { a: { type: 'number', 'x-ref': { kind: 'workflow' } } },
    })
    expect(schema.properties?.[0].schema.xRef).toBeUndefined()
    expect(warnings).toHaveLength(1)
  })

  it('drops an x-requiredWhen whole for an extra member or a bad value', () => {
    const whens: JsonValue[] = [
      { input: 'a', mapped: true, extra: 1 },
      { input: 'a' },
      { input: 'a', mapped: 'yes' },
      { input: '', mapped: true },
      4,
    ]
    for (const when of whens) {
      const { schema, warnings } = read({
        type: 'object',
        properties: { a: { type: 'string', 'x-requiredWhen': when } },
      })
      expect(schema.properties?.[0].schema.requiredWhen, JSON.stringify(when)).toBeUndefined()
      expect(warnings, JSON.stringify(when)).toHaveLength(1)
    }
  })

  describe('the since rule', () => {
    const raised: Record<string, number> = {
      ...SINCE,
      'keyword.minLength': 2,
      'x-ref.bundle': 2,
      'x-requiredWhen.mapped': 2,
    }
    const raw = {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1 },
        ref: { type: 'string', 'x-ref': { kind: 'workflow', bundle: 'npqs' } },
        cond: { type: 'string', 'x-requiredWhen': { input: 'i', mapped: true } },
      },
    }

    it('ignores items newer than the file declares, with a warning that names the needed format', () => {
      const { schema, warnings } = read(raw, { major: 1, minor: 1 }, raised)
      const [name, ref, cond] = (schema.properties ?? []).map((p) => p.schema)
      expect(name.minLength).toBeUndefined()
      expect(ref.xRef).toBeUndefined()
      expect(cond.requiredWhen).toBeUndefined()
      expect(warnings).toHaveLength(3)
      for (const w of warnings) expect(w.message).toContain('1.2')
    })

    it('honours them in a file that declares that minor', () => {
      const { schema, warnings } = read(raw, { major: 1, minor: 2 }, raised)
      const [name, ref, cond] = (schema.properties ?? []).map((p) => p.schema)
      expect(warnings).toEqual([])
      expect(name.minLength).toBe(1)
      expect(ref.xRef?.bundle).toEqual({ literal: 'npqs' })
      expect(cond.requiredWhen).toEqual({ input: 'i', mapped: true })
    })

    it('ignores a keyword the table lacks, whatever the minor', () => {
      const { warnings } = read(
        { type: 'object', properties: { a: { type: 'string', pattern: 'x' } } },
        { major: 1, minor: 9 },
      )
      expect(warnings[0].message).toContain('not part of the format')
    })
  })
})

describe('checkValue', () => {
  it('checks types, null matching nothing, and integer', () => {
    expect(codes(check({ type: 'string' }, 3))).toEqual([['wrong_type', '/plugin_properties']])
    expect(codes(check({ type: 'string' }, null))).toEqual([['wrong_type', '/plugin_properties']])
    expect(check({ type: 'integer' }, 1.5)[0]).toMatchObject({ code: 'wrong_type', expected: 'integer' })
    expect(check({ type: 'integer' }, 2)).toEqual([])
    expect(check({ type: 'number' }, 2.5)).toEqual([])
    expect(check({ type: 'boolean' }, false)).toEqual([])
    expect(check({ type: 'array' }, {})[0].message).toBe('`plugin_properties` must be an array')
    expect(check({ type: 'object' }, [])).toHaveLength(1)
  })

  it('gives a wrong type one problem and no more', () => {
    expect(check({ type: 'string', minLength: 3, enum: ['abc'] }, 7)).toHaveLength(1)
  })

  it('checks enum, minLength by code points, and minItems', () => {
    expect(check({ type: 'string', enum: ['a', 'b'] }, 'c')[0]).toMatchObject({
      code: 'not_in_enum',
      expected: ['a', 'b'],
    })
    expect(check({ enum: [{ a: 1 }] }, { a: 1 })).toEqual([])
    expect(check({ type: 'string', minLength: 1 }, '')[0]).toMatchObject({ code: 'too_short', expected: 1 })
    expect(check({ type: 'string', minLength: 1 }, '😀')).toEqual([])
    expect(check({ type: 'array', minItems: 2 }, [1])[0]).toMatchObject({ code: 'too_few_items', expected: 2 })
  })

  it('walks members in declaration order, then required-only names, then additionalProperties', () => {
    const schema: JsonValue = {
      type: 'object',
      required: ['b', 'ghost'],
      properties: { b: { type: 'string' }, a: { type: 'string' } },
      additionalProperties: { type: 'number' },
    }
    expect(codes(check(schema, { a: 1, b: 2, z: 'x', y: 'x' }))).toEqual([
      ['wrong_type', '/plugin_properties/b'],
      ['wrong_type', '/plugin_properties/a'],
      ['missing_required', '/plugin_properties/ghost'],
      ['wrong_type', '/plugin_properties/z'],
      ['wrong_type', '/plugin_properties/y'],
    ])
  })

  it('does not constrain undeclared members without additionalProperties', () => {
    expect(check({ type: 'object', properties: { a: { type: 'string' } } }, { other: 1 })).toEqual([])
  })

  it('escapes member names in pointers and checks array items by index', () => {
    const schema: JsonValue = { type: 'object', properties: { 'a/b': { type: 'array', items: { type: 'string' } } } }
    expect(codes(check(schema, { 'a/b': ['x', 2] }))).toEqual([['wrong_type', '/plugin_properties/a~1b/1']])
  })

  it('treats a present null as present, so required passes the presence check and type fails', () => {
    const schema: JsonValue = { type: 'object', required: ['a'], properties: { a: { type: 'string' } } }
    expect(codes(check(schema, { a: null }))).toEqual([['wrong_type', '/plugin_properties/a']])
  })

  describe('x-requiredWhen', () => {
    const schema: JsonValue = {
      type: 'object',
      properties: {
        dispatch: { type: 'string', 'x-requiredWhen': { input: 'tok', mapped: false } },
        reply: { type: 'string', 'x-requiredWhen': { input: 'tok', mapped: true } },
      },
    }
    const inputs = (presence?: 'always' | 'maybe'): InputPresence => new Map(presence ? [['tok', presence]] : [])

    it('is not evaluated without inputs', () => {
      expect(check(schema, {})).toEqual([])
    })

    it('is certain when the input is unmapped (mapped: false) or always mapped (mapped: true)', () => {
      expect(check(schema, {}, inputs())).toEqual([
        expect.objectContaining({
          code: 'missing_required_when',
          pointer: '/plugin_properties/dispatch',
          certain: true,
        }),
      ])
      expect(check(schema, {}, inputs('always'))).toEqual([
        expect.objectContaining({
          code: 'missing_required_when',
          pointer: '/plugin_properties/reply',
          certain: true,
          condition: { input: 'tok', mapped: true },
        }),
      ])
    })

    it('can hold in both directions for a maybe input, with certain: false', () => {
      const problems = check(schema, {}, inputs('maybe'))
      expect(problems.map((p) => [p.pointer, p.certain])).toEqual([
        ['/plugin_properties/dispatch', false],
        ['/plugin_properties/reply', false],
      ])
    })

    it('reports nothing when the member is present', () => {
      expect(check(schema, { dispatch: 'x', reply: 'y' }, inputs('maybe'))).toEqual([])
    })

    it('lets a plain required win over the condition', () => {
      const both: JsonValue = {
        type: 'object',
        required: ['a'],
        properties: { a: { type: 'string', 'x-requiredWhen': { input: 'tok', mapped: false } } },
      }
      expect(check(both, {}, inputs())[0].code).toBe('missing_required')
    })
  })
})
