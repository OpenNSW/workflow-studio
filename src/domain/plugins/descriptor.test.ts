// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { parseDescriptor, type PluginDescriptor, type DescriptorProblem } from '@/domain/plugins/descriptor'
import { SINCE } from '@/domain/plugins/since'

const BASE = {
  schema: 'workflow-studio/plugin@1.0',
  taskType: 'X',
  title: 'X',
  source: 's',
  mode: 'sync',
  outputNamespace: 'optional',
  properties: { type: 'object', properties: {} },
}
const text = (over: Record<string, unknown>, drop: string[] = []): string => {
  const o: Record<string, unknown> = { ...BASE, ...over }
  for (const k of drop) delete o[k]
  return JSON.stringify(o)
}
const ok = (t: string, expected: string | null = 'X', since = SINCE) => {
  const r = parseDescriptor('plugins/X.json', t, expected, since)
  if ('problem' in r) throw new Error(JSON.stringify(r.problem))
  return r as { descriptor: PluginDescriptor; warnings: { code: string; pointer: string }[] }
}
const bad = (t: string, expected: string | null = 'X'): DescriptorProblem => {
  const r = parseDescriptor('plugins/X.json', t, expected)
  if (!('problem' in r)) throw new Error('expected a problem')
  return r.problem
}

describe('parseDescriptor', () => {
  it('reads a minimal descriptor with defaults', () => {
    const { descriptor, warnings } = ok(text({}))
    expect(warnings).toEqual([])
    expect(descriptor).toMatchObject({
      taskType: 'X',
      description: '',
      states: [],
      propertiesInvalid: 'parks',
      inputs: [],
      outputs: [],
      properties: { type: 'object' },
    })
  })

  it('skips the name check when no expected task type is given', () => {
    expect(ok(text({ taskType: 'Y' }), null).descriptor.taskType).toBe('Y')
  })

  it('reports invalid JSON and a duplicate key with their position', () => {
    expect(bad('{\n "a": 1,\n "a": 2\n}')).toMatchObject({ code: 'duplicate_key', line: 3 })
    expect(bad('{ nope')).toMatchObject({ code: 'invalid_json', line: 1 })
  })

  it.each([
    ['a non-object', '[1]'],
    ['no schema', JSON.stringify({ ...BASE, schema: undefined })],
    ['a non-string schema', text({ schema: { type: 'object' } })],
    ['a malformed schema', text({ schema: 'workflow-studio/plugin@x' })],
    ['another major', text({ schema: 'workflow-studio/plugin@2.0' })],
    ['another product', text({ schema: 'other/plugin@1.0' })],
  ])('refuses %s with unknown_schema_version', (_n, t) => {
    expect(bad(t).code).toBe('unknown_schema_version')
  })

  it('refuses a newer major as newer, and an older one as not read', () => {
    expect(bad(text({ schema: 'workflow-studio/plugin@2.0' })).message).toContain('newer format')
    const older = bad(text({ schema: 'workflow-studio/plugin@0.9' }))
    expect(older.code).toBe('unknown_schema_version')
    expect(older.message).not.toContain('newer format')
    expect(older.message).toContain('is not a format this studio reads')
  })

  it('refuses a name mismatch naming both', () => {
    const p = bad(text({ taskType: 'Y' }))
    expect(p.code).toBe('task_type_mismatch')
    expect(p.message).toContain('"Y"')
    expect(p.message).toContain('"X"')
  })

  it.each([
    ['taskType not a string', { taskType: 3 }],
    ['empty title', { title: '' }],
    ['missing source', { source: undefined }],
    ['description not a string', { description: 3 }],
    ['mode missing', { mode: undefined }],
    ['mode not a string', { mode: 1 }],
    ['states not strings', { states: [1] }],
    ['outputNamespace not a string', { outputNamespace: false }],
    ['propertiesInvalid not a string', { propertiesInvalid: 1 }],
    ['properties not an object', { properties: [] }],
    ['properties of type string', { properties: { type: 'string' } }],
    ['inputs not an array', { inputs: {} }],
    ['input without a name', { inputs: [{ description: 'd' }] }],
    ['input description not a string', { inputs: [{ name: 'a', description: 1 }] }],
    ['input required not a boolean', { inputs: [{ name: 'a', required: 'y' }] }],
    ['outputs not an array', { outputs: 'x' }],
    ['output without a name', { outputs: [{}] }],
  ])('refuses invalid_descriptor: %s', (_n, over) => {
    expect(bad(JSON.stringify({ ...BASE, ...over })).code).toBe('invalid_descriptor')
  })

  it('warns for a newer minor and for unknown members, values and keywords, with fallbacks', () => {
    const { descriptor, warnings } = ok(
      text({
        schema: 'workflow-studio/plugin@1.3',
        mode: 'x',
        outputNamespace: 'y',
        propertiesInvalid: 'z',
        extra: 1,
        inputs: [{ name: 'a', zzz: 1 }],
        outputs: [{ name: 'o', required: true }],
      }),
    )
    expect(descriptor.mode).toBeNull()
    expect(descriptor.outputNamespace).toBeNull()
    expect(descriptor.propertiesInvalid).toBe('parks')
    expect(warnings.map((w) => w.code).sort()).toEqual([
      'newer_minor',
      'unknown_member',
      'unknown_member',
      'unknown_member',
      'unknown_value',
      'unknown_value',
      'unknown_value',
    ])
  })

  it('treats a top-level member newer than the file declares as absent, with a warning', () => {
    const since = { ...SINCE, 'descriptor.states': 1 }
    const { descriptor, warnings } = ok(text({ states: ['A'] }), 'X', since)
    expect(descriptor.states).toEqual([])
    expect(warnings).toEqual([expect.objectContaining({ code: 'unknown_member', pointer: '/states' })])
  })

  it('treats an enum value newer than the file declares as unknown', () => {
    const since = { ...SINCE, 'mode.suspends': 1 }
    const { descriptor, warnings } = ok(text({ mode: 'suspends' }), 'X', since)
    expect(descriptor.mode).toBeNull()
    expect(warnings[0]).toMatchObject({ code: 'unknown_value', pointer: '/mode' })
  })

  it('ignores an input or output member newer than the file declares, value included', () => {
    const since = { ...SINCE, 'input.required': 1, 'input.description': 1, 'output.description': 1 }
    const { descriptor, warnings } = ok(
      text({
        inputs: [{ name: 'a', description: 'd', required: true }],
        outputs: [{ name: 'o', description: 'd' }],
      }),
      'X',
      since,
    )
    expect(descriptor.inputs).toEqual([{ name: 'a', description: '', required: false }])
    expect(descriptor.outputs).toEqual([{ name: 'o', description: '' }])
    expect(warnings.map((w) => w.pointer).sort()).toEqual([
      '/inputs/0/description',
      '/inputs/0/required',
      '/outputs/0/description',
    ])
  })

  it('refuses an input whose name member is newer than the file declares', () => {
    const r = parseDescriptor('plugins/X.json', text({ inputs: [{ name: 'a' }] }), 'X', { ...SINCE, 'input.name': 1 })
    expect('problem' in r && r.problem.code).toBe('invalid_descriptor')
  })

  it('reads inputs and outputs', () => {
    const { descriptor } = ok(
      text({ inputs: [{ name: 'a', description: 'd', required: true }, { name: 'b' }], outputs: [{ name: '' }] }),
    )
    expect(descriptor.inputs).toEqual([
      { name: 'a', description: 'd', required: true },
      { name: 'b', description: '', required: false },
    ])
    expect(descriptor.outputs).toEqual([{ name: '', description: '' }])
  })

  it('forces the root property schema to type object and carries schema warnings with the file path', () => {
    const { descriptor, warnings } = ok(text({ properties: { properties: { a: { type: 'string', pattern: 'x' } } } }))
    expect(descriptor.properties.type).toBe('object')
    expect(warnings).toHaveLength(1)
  })
})
