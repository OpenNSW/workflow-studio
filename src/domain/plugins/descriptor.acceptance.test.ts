// @vitest-environment node
// The descriptor format's versioning and lenient reading (spec Decisions after critique 1 and 2). Descriptors are
// written inline; no fixture workspace is needed.
import { describe, expect, it } from 'vitest'
import { DESCRIPTOR_VERSION, parseDescriptor, type PluginDescriptor } from '@/domain/plugins/descriptor'
import { checkValue, readPropertySchema } from '@/domain/plugins/schema'
import { descriptorText, minimalDescriptor } from '@/test/acceptance/pluginFixtures'

const PROPS = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string', minLength: 1 } },
}

function parsed(path: string, raw: Record<string, unknown>, expected: string | null = 'X') {
  const result = parseDescriptor(path, descriptorText(raw), expected)
  if ('problem' in result) throw new Error(`unexpected problem: ${JSON.stringify(result.problem)}`)
  return result as { descriptor: PluginDescriptor; warnings: { code: string; pointer: string; message: string }[] }
}

describe('Decisions: versions are workflow-studio/plugin@<major>.<minor>', () => {
  it('Decision: the studio knows format 1.0', () => {
    expect(DESCRIPTOR_VERSION).toEqual({ major: 1, minor: 0 })
  })

  it('Decision: @1.0 and @1 (minor read as 0) load without warnings', () => {
    const a = parsed('plugins/X.json', minimalDescriptor('X', PROPS))
    expect(a.descriptor.version).toEqual({ major: 1, minor: 0 })
    expect(a.warnings).toEqual([])

    const b = parsed('plugins/X.json', minimalDescriptor('X', PROPS, { schema: 'workflow-studio/plugin@1' }))
    expect(b.descriptor.version).toEqual({ major: 1, minor: 0 })
    expect(b.warnings).toEqual([])
  })

  it('Decision: a newer minor loads with newer_minor and its 1.0 keywords are still checked', () => {
    const { descriptor, warnings } = parsed(
      'plugins/X.json',
      minimalDescriptor('X', PROPS, { schema: 'workflow-studio/plugin@1.7' }),
    )
    expect(descriptor.version).toEqual({ major: 1, minor: 7 })
    expect(warnings.map((w) => w.code)).toEqual(['newer_minor'])
    expect(checkValue(descriptor.properties, { name: '' }, '/plugin_properties')).toEqual([
      expect.objectContaining({ code: 'too_short', pointer: '/plugin_properties/name', expected: 1 }),
    ])
    expect(checkValue(descriptor.properties, {}, '/plugin_properties')).toEqual([
      expect.objectContaining({ code: 'missing_required', pointer: '/plugin_properties/name' }),
    ])
  })

  it('Decision: a different major is refused with unknown_schema_version', () => {
    for (const schema of ['workflow-studio/plugin@2.0', 'workflow-studio/plugin@0.9', 'workflow-studio/plugin']) {
      const result = parseDescriptor('plugins/X.json', descriptorText(minimalDescriptor('X', PROPS, { schema })), 'X')
      expect('problem' in result, schema).toBe(true)
      if ('problem' in result) {
        expect(result.problem.code, schema).toBe('unknown_schema_version')
        expect(result.problem.path, schema).toBe('plugins/X.json')
      }
    }
  })

  it('Decision: unknown members and enum values are warnings with a fallback, never a refusal', () => {
    const { descriptor, warnings } = parsed(
      'plugins/X.json',
      minimalDescriptor('X', PROPS, {
        mode: 'sometimes',
        outputNamespace: 'shared',
        propertiesInvalid: 'retries',
        futureMember: { anything: true },
        inputs: [{ name: 'payload', description: 'body', required: false, schema: { type: 'object' } }],
        outputs: [{ name: '', description: 'result', example: 1 }],
      }),
    )
    expect(descriptor.mode).toBeNull()
    expect(descriptor.outputNamespace).toBeNull()
    // The stricter reading is the deliberate fallback for an unknown propertiesInvalid value.
    expect(descriptor.propertiesInvalid).toBe('parks')
    expect(descriptor.inputs).toEqual([{ name: 'payload', description: 'body', required: false }])
    expect(descriptor.outputs).toEqual([{ name: '', description: 'result' }])

    const codes = warnings.map((w) => w.code)
    expect(codes.filter((c) => c === 'unknown_value')).toHaveLength(3)
    expect(codes.filter((c) => c === 'unknown_member')).toHaveLength(3)
    expect(warnings).toHaveLength(6)
  })

  it("Decision: readPropertySchema takes the file's parsed version and ignores an unknown keyword with a warning", () => {
    const raw = { type: 'object', properties: { path: { type: 'string', pattern: '^/' } } }
    const { schema, warnings } = readPropertySchema(raw, '/properties', 'plugins/X.json', { major: 1, minor: 0 })
    expect(warnings).toEqual([
      expect.objectContaining({ code: 'unsupported_keyword', keyword: 'pattern', path: 'plugins/X.json' }),
    ])
    expect(checkValue(schema, { path: 'relative' }, '/plugin_properties')).toEqual([])
    expect(checkValue(schema, { path: 3 }, '/plugin_properties')).toEqual([
      expect.objectContaining({ code: 'wrong_type', pointer: '/plugin_properties/path', expected: 'string' }),
    ])
  })

  it("Decision: a descriptor's top level has no `schema` object (the property schema sits under `properties`)", () => {
    const result = parseDescriptor(
      'plugins/X.json',
      descriptorText({ ...minimalDescriptor('X', PROPS), schema: { type: 'object' } }),
      'X',
    )
    expect('problem' in result).toBe(true)
    if ('problem' in result) expect(result.problem.code).toBe('unknown_schema_version')
  })
})
