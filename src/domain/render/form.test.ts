import { describe, expect, it } from 'vitest'
import { customKeywords, readFormTemplate } from '@/domain/render/form'

describe('readFormTemplate', () => {
  it('returns the schema and uiSchema, or null for a missing uiSchema', () => {
    expect(readFormTemplate({ schema: { type: 'object' }, uiSchema: { type: 'VerticalLayout' } })).toEqual({
      schema: { type: 'object' },
      uiSchema: { type: 'VerticalLayout' },
    })
    expect(readFormTemplate({ schema: {} })).toEqual({ schema: {}, uiSchema: null })
  })

  it('says why a value is not a form', () => {
    expect(readFormTemplate([])).toHaveProperty('problem')
    expect(readFormTemplate({ schema: 3 })).toHaveProperty('problem')
  })
})

describe('customKeywords', () => {
  it('finds every x- keyword with the pointer of the property it sits on', () => {
    const schema = {
      properties: { a: { type: 'string', 'x-search': { url: 'x' } }, 'b/c': { items: [{ 'x-file': true }] } },
    }
    expect(customKeywords(schema)).toEqual([
      { pointer: '/properties/a', keyword: 'x-search' },
      { pointer: '/properties/b~1c/items/0', keyword: 'x-file' },
    ])
  })

  it('finds none in a plain schema or a scalar', () => {
    expect(customKeywords({ type: 'object' })).toEqual([])
    expect(customKeywords(3)).toEqual([])
  })
})
