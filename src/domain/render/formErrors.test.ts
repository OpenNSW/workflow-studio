import { describe, expect, it } from 'vitest'
import { isPresentEmpty, missingFieldsKey, requiredErrors } from '@/domain/render/formErrors'

const schema = {
  type: 'object',
  required: ['name', 'items'],
  properties: {
    name: { type: 'string' },
    items: { type: 'array', items: { type: 'object', required: ['code'], properties: { code: { type: 'string' } } } },
    party: { type: 'object', required: ['city'], properties: { city: { type: 'string' } } },
  },
}

const missing = (errors: ReturnType<typeof requiredErrors>) =>
  errors.map((e) => `${e.instancePath}:${e.params.missingProperty}`)

describe('requiredErrors', () => {
  it('reports a required field that is absent, blank or an empty list', () => {
    expect(missing(requiredErrors(schema, {}))).toEqual([':name', ':items'])
    expect(missing(requiredErrors(schema, { name: '  ', items: [] }))).toEqual([':name', ':items'])
    expect(requiredErrors(schema, { name: 'x', items: [{ code: 'a' }] })).toEqual([])
  })

  it('goes down into objects and list items that are there', () => {
    expect(missing(requiredErrors(schema, { name: 'x', items: [{ code: '' }], party: {} }))).toEqual([
      '/items/0:code',
      '/party:city',
    ])
  })

  it('has the shape and message the renderers expect', () => {
    expect(requiredErrors(schema, { items: [1] })[0]).toEqual({
      instancePath: '',
      schemaPath: '#/required',
      keyword: 'required',
      params: { missingProperty: 'name' },
      message: 'is a required property',
    })
  })

  it('finds nothing for a schema that isn’t an object', () => {
    expect(requiredErrors(undefined, {})).toEqual([])
    expect(requiredErrors(true, {})).toEqual([])
  })
})

describe('isPresentEmpty', () => {
  it('is true only for a key that is there but empty', () => {
    const [name] = requiredErrors(schema, { name: '' })
    expect(isPresentEmpty({ name: '' }, name)).toBe(true)
    expect(isPresentEmpty({}, name)).toBe(false)
    const [code] = requiredErrors(schema, { name: 'x', items: [{}] }).filter((e) => e.instancePath !== '')
    expect(isPresentEmpty({ items: [{}] }, code)).toBe(false)
    expect(isPresentEmpty({ items: 'nope' }, code)).toBe(false)
  })
})

describe('missingFieldsKey', () => {
  it('is the same for lists naming the same fields', () => {
    expect(missingFieldsKey(requiredErrors(schema, {}))).toBe(missingFieldsKey(requiredErrors(schema, { name: '' })))
    expect(missingFieldsKey([])).toBe('')
  })
})
