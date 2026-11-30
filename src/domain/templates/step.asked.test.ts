import { describe, expect, it } from 'vitest'
import type { WorkflowNode } from '@/domain/artifacts/types'
import { BUILTIN_DESCRIPTOR_FILES } from '@/domain/plugins/builtin'
import { buildCatalogue, findEntry } from '@/domain/plugins/catalogue'
import { askedProperties, blockingProperties } from '@/domain/templates/step'

const catalogue = buildCatalogue(BUILTIN_DESCRIPTOR_FILES, { listed: [] })
const entry = (type: string) => {
  const found = findEntry(catalogue, type)
  if (found === undefined) throw new Error(`no ${type}`)
  return found
}
const node = (input_mapping?: Record<string, string>): WorkflowNode => ({ id: 'n', type: 'TASK', input_mapping })

describe('askedProperties names with / or ~', () => {
  it('gives the name a pointer segment stands for', () => {
    const base = entry('PAYMENT')
    const odd: typeof base = {
      ...base,
      descriptor: {
        ...base.descriptor,
        properties: {
          type: 'object',
          required: ['a/b', 'c~d'],
          properties: [
            { name: 'a/b', schema: { type: 'string' } },
            { name: 'c~d', schema: { type: 'string' } },
          ],
        },
      },
    }
    expect(askedProperties(odd, node())).toEqual(['a/b', 'c~d'])
  })
})

describe('askedProperties', () => {
  it('asks for the required properties the prefill does not give', () => {
    expect(askedProperties(entry('PAYMENT'), node())).toEqual(['org_id', 'service_id', 'amount'])
    expect(askedProperties(entry('AUTH_API_CALL'), node())).toEqual([])
  })

  it('does not ask for what the node’s inputs make unnecessary', () => {
    expect(askedProperties(entry('PAYMENT'), node({ 'order.amount': 'amount' }))).toEqual(['org_id', 'service_id'])
  })
})

describe('blockingProperties', () => {
  it('lists what a plugin that parks would refuse, and nothing once it is filled', () => {
    const payment = entry('PAYMENT')
    expect(blockingProperties(payment, { currency: 'LKR' }, node()).map((p) => p.pointer)).toEqual([
      '/plugin_properties/org_id',
      '/plugin_properties/service_id',
      '/plugin_properties/amount',
    ])
    expect(blockingProperties(payment, { org_id: 'o', service_id: 's', amount: 1, currency: 'LKR' }, node())).toEqual(
      [],
    )
  })

  it('does not count a requirement the node’s optional inputs may cause', () => {
    const maybe = node({ 'order.amount?': 'amount' })
    expect(blockingProperties(entry('PAYMENT'), { org_id: 'o', service_id: 's', currency: 'LKR' }, maybe)).toEqual([])
  })

  it('has nothing to say for a plugin that ignores invalid properties', () => {
    expect(blockingProperties(entry('USER_INPUT'), {}, node())).toEqual([])
  })
})
