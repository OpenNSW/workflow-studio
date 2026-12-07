import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@/domain/json/parse'
import { localDate, sampleData } from '@/domain/render/sampleData'

const TODAY = '2026-12-07'

describe('sampleData', () => {
  it('prefers a default, then a const, then the first enum value, then the first example', () => {
    const schema: JsonValue = {
      type: 'object',
      properties: {
        d: { type: 'string', default: 'dflt', enum: ['x'] },
        c: { const: 'fixed' },
        e: { type: 'string', enum: ['first', 'second'] },
        x: { type: 'string', examples: ['ex'] },
        y: { type: 'string', example: 'single' },
        o: { oneOf: [{ const: 'one', title: 'One' }, { const: 'two' }] },
      },
    }
    expect(sampleData(schema, { today: TODAY })).toEqual({
      d: 'dflt',
      c: 'fixed',
      e: 'first',
      x: 'ex',
      y: 'single',
      o: 'one',
    })
  })

  it('makes a value of each type that its limits accept', () => {
    const schema = {
      type: 'object',
      properties: {
        name: { type: 'string', title: 'Exporter name' },
        short: { type: 'string', maxLength: 4 },
        long: { type: 'string', title: 'A', minLength: 12 },
        when: { type: 'string', format: 'date' },
        at: { type: 'string', format: 'date-time' },
        mail: { type: 'string', format: 'email' },
        qty: { type: 'integer', minimum: 5 },
        cap: { type: 'number', maximum: 0.5 },
        ok: { type: 'boolean' },
        nullable: { type: ['null', 'string'], title: 'N' },
      },
    }
    expect(sampleData(schema, { today: TODAY })).toEqual({
      name: 'Sample Exporter name',
      short: 'Samp',
      long: 'Sample Axxxx',
      when: TODAY,
      at: `${TODAY}T09:00:00Z`,
      mail: 'trader@example.com',
      qty: 5,
      cap: 0.5,
      ok: true,
      nullable: 'Sample N',
    })
  })

  it('fills nested objects and one list item, and follows local $refs', () => {
    const schema = {
      type: 'object',
      definitions: { item: { type: 'object', properties: { code: { type: 'string', enum: ['A1'] } } } },
      properties: {
        party: { type: 'object', properties: { city: { type: 'string', default: 'Colombo' } } },
        items: { type: 'array', items: { $ref: '#/definitions/item' } },
        tags: { type: 'array' },
      },
    }
    expect(sampleData(schema)).toEqual({ party: { city: 'Colombo' }, items: [{ code: 'A1' }], tags: [] })
  })

  it('labels a {value, label} pair with the title of the chosen value', () => {
    const unit = {
      type: 'object',
      properties: {
        value: {
          type: 'string',
          oneOf: [
            { const: 'KGM', title: 'kilogram (kg)' },
            { const: 'GRM', title: 'gram' },
          ],
        },
        label: { type: 'string' },
      },
    }
    const untitled = {
      ...unit,
      properties: { ...unit.properties, value: { type: 'string', oneOf: [{ const: 'GRM' }] } },
    }
    expect(sampleData({ type: 'object', properties: { unit, untitled } })).toEqual({
      unit: { value: 'KGM', label: 'kilogram (kg)' },
      untitled: { value: 'GRM', label: 'Sample label' },
    })
  })

  it('leaves file fields, patterned strings and computed fields empty', () => {
    const schema = {
      type: 'object',
      properties: {
        doc: { type: 'string', format: 'file' },
        hs: { type: 'string', pattern: '^[0-9]{6}$' },
        total: { type: 'number', 'x-computed': { formula: 'a+b' } },
        broken: { $ref: '#/nowhere' },
      },
    }
    expect(sampleData(schema)).toEqual({})
  })

  it('asks for a search field’s value', () => {
    const schema = {
      type: 'object',
      properties: { country: { type: 'string', 'x-search': { service: 'static-data', params: { id: 'c' } } } },
    }
    expect(sampleData(schema, { searchValue: () => 'LK' })).toEqual({ country: 'LK' })
    expect(sampleData(schema)).toEqual({})
  })

  it('gives an empty object for a schema that isn’t an object', () => {
    expect(sampleData(null)).toEqual({})
    expect(sampleData({ type: 'string' })).toEqual({})
  })

  it('stops at a self-referencing schema', () => {
    const schema = { type: 'object', properties: { next: { $ref: '#' } } }
    expect(() => sampleData(schema)).not.toThrow()
  })
})

describe('localDate', () => {
  it('is the local calendar day', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})
