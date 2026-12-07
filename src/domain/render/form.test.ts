import { describe, expect, it } from 'vitest'
import { isStepperForm, readFormTemplate } from '@/domain/render/form'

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

describe('isStepperForm', () => {
  it('is true for a root Categorization whose variant is stepper', () => {
    expect(isStepperForm({ type: 'Categorization', options: { variant: 'stepper' }, elements: [] })).toBe(true)
  })

  it('is false for tabs, another layout, no options or no UI schema', () => {
    expect(isStepperForm({ type: 'Categorization', elements: [] })).toBe(false)
    expect(isStepperForm({ type: 'Categorization', options: { variant: 'tabs' } })).toBe(false)
    expect(isStepperForm({ type: 'VerticalLayout', options: { variant: 'stepper' } })).toBe(false)
    expect(isStepperForm(null)).toBe(false)
    expect(isStepperForm(undefined)).toBe(false)
  })
})
