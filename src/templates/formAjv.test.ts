import { describe, expect, it } from 'vitest'
import { defaultTranslator, type ErrorTranslator, type JsonSchema } from '@jsonforms/core'
import { formAjv, formErrorTranslator } from '@/templates/formAjv'

type ErrorObject = Parameters<ErrorTranslator>[0]

const translate = defaultTranslator

describe('formAjv', () => {
  it('fills in defaults as it validates', () => {
    const data: Record<string, unknown> = {}
    formAjv.validate({ type: 'object', properties: { n: { type: 'number', default: 2 } } }, data)
    expect(data).toEqual({ n: 2 })
  })

  it('resolves $data references', () => {
    const schema = {
      type: 'object',
      properties: { low: { type: 'number', maximum: { $data: '1/high' } }, high: { type: 'number' } },
    }
    expect(formAjv.validate(schema, { low: 1, high: 2 })).toBe(true)
    expect(formAjv.validate(schema, { low: 3, high: 2 })).toBe(false)
  })
})

describe('formErrorTranslator', () => {
  const from = { type: 'string', title: 'Departure', formatMaximum: { $data: '1/to' } }
  const until = { type: 'string', formatMaximum: { $data: '1/untitled' } }
  const root = {
    type: 'object',
    properties: { trip: { type: 'object', properties: { from, to: { type: 'string', title: 'Arrival' }, until } } },
  } as JsonSchema
  const error = (instancePath: string, parentSchema: unknown): ErrorObject =>
    ({
      keyword: 'formatMaximum',
      instancePath,
      schemaPath: '',
      params: {},
      parentSchema,
      message: 'raw',
    }) as ErrorObject

  it('names both dates of a date-order error by their titles', () => {
    const t = formErrorTranslator(root)
    const props = root.properties!.trip.properties!
    expect(t(error('/trip/from', props.from), translate, undefined)).toBe('Departure cannot be later than Arrival')
  })

  it('falls back to the key of an untitled sibling, and to "This date" for an untitled field', () => {
    const t = formErrorTranslator(root)
    const props = root.properties!.trip.properties!
    expect(t(error('/trip/until', props.until), translate, undefined)).toBe('This date cannot be later than untitled')
  })

  it('leaves any other error to JSON Forms', () => {
    const t = formErrorTranslator(root)
    const other = { keyword: 'minLength', instancePath: '/a', schemaPath: '', params: {}, message: 'too short' }
    expect(t(other as ErrorObject, translate, undefined)).toBe('too short')
  })
})
