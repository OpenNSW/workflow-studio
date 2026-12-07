// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { BUILTIN_DESCRIPTOR_FILES } from '@/domain/plugins/builtin'
import { buildCatalogue } from '@/domain/plugins/catalogue'

describe('BUILTIN_DESCRIPTOR_FILES', () => {
  it('holds one builtin/<TASK_TYPE>.json file per built-in, sorted by path', () => {
    const paths = BUILTIN_DESCRIPTOR_FILES.map((f) => f.path)
    expect(paths).toHaveLength(10)
    expect(paths).toEqual([...paths].sort())
    for (const p of paths) expect(p).toMatch(/^builtin\/[A-Z_]+\.json$/)
  })

  it('parses every file without a problem or a warning', () => {
    const catalogue = buildCatalogue(BUILTIN_DESCRIPTOR_FILES, { listed: [] })
    expect(catalogue.problems).toEqual([])
    expect(catalogue.entries).toHaveLength(10)
    for (const e of catalogue.entries) expect(e.warnings, e.descriptor.taskType).toEqual([])
  })

  it('gives every required string minLength 1 and every required array minItems 1', () => {
    const catalogue = buildCatalogue(BUILTIN_DESCRIPTOR_FILES, { listed: [] })
    const walk = (schema: import('@/domain/plugins/descriptor').PropertySchema, where: string): void => {
      for (const name of schema.required ?? []) {
        const member = schema.properties?.find((p) => p.name === name)?.schema
        if (member?.type === 'string' && member.enum === undefined) expect(member.minLength, `${where}.${name}`).toBe(1)
        if (member?.type === 'array') expect(member.minItems, `${where}.${name}`).toBe(1)
      }
      for (const p of schema.properties ?? []) walk(p.schema, `${where}.${p.name}`)
      if (schema.items) walk(schema.items, `${where}[]`)
    }
    for (const e of catalogue.entries) walk(e.descriptor.properties, e.descriptor.taskType)
  })

  it('names only real inputs: no placeholder such as <source_input>', () => {
    const catalogue = buildCatalogue(BUILTIN_DESCRIPTOR_FILES, { listed: [] })
    for (const e of catalogue.entries) {
      for (const input of e.descriptor.inputs) expect(input.name, e.descriptor.taskType).toMatch(/^\w+$/)
    }
  })
})
