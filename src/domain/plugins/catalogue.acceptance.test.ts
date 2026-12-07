// @vitest-environment node
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), loaded into a memory store. Workspace
// descriptors are added at `plugins/<TASK_TYPE>.json`, the location the design fixes.
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, type Workspace } from '@/domain/workspace'
import { findEntry } from '@/domain/plugins/catalogue'
import { checkPluginProperties } from '@/domain/plugins/step'
import type { PropertySchema } from '@/domain/plugins/descriptor'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import {
  addStep,
  BUILTIN_TASK_TYPES,
  descriptorText,
  minimalDescriptor,
  stepOf,
} from '@/test/acceptance/pluginFixtures'

async function open(files: Record<string, string>): Promise<Workspace> {
  return openWorkspace(createMemoryStore(files))
}

function member(schema: PropertySchema, name: string): PropertySchema {
  const found = schema.properties?.find((p) => p.name === name)
  expect(found, `property ${name}`).toBeDefined()
  return found!.schema
}

function memberNames(schema: PropertySchema): string[] {
  return (schema.properties ?? []).map((p) => p.name)
}

describe('AT-1: built-in catalogue', () => {
  it('AT-1: workspace-npqs with no workspace descriptors loads exactly the 10 built-ins, with modes and states', async () => {
    const ws = await open(fixtureFiles('workspace-npqs'))
    const catalogue = ws.plugins

    expect(catalogue.problems).toEqual([])
    const taskTypes = catalogue.entries.map((e) => e.descriptor.taskType)
    expect([...taskTypes].sort()).toEqual([...BUILTIN_TASK_TYPES].sort())
    // Entries are sorted by task type.
    expect(taskTypes).toEqual([...taskTypes].sort())

    for (const entry of catalogue.entries) {
      const t = entry.descriptor.taskType
      expect(entry.origin.kind, t).toBe('builtin')
      expect(entry.origin.path, t).toBe(`builtin/${t}.json`)
      expect(entry.descriptor.title.trim(), t).not.toBe('')
      expect(entry.descriptor.source.trim(), t).not.toBe('')
      // A built-in that loads with a warning would be a defect in the shipped file.
      expect(entry.warnings, t).toEqual([])
    }

    for (const t of ['USER_INPUT', 'EXTERNAL_REVIEW', 'PAYMENT']) {
      expect(findEntry(catalogue, t)?.descriptor.mode, t).toBe('suspends')
    }
    for (const t of ['VALUE_WRITER', 'AUTH_API_CALL']) {
      expect(findEntry(catalogue, t)?.descriptor.mode, t).toBe('sync')
    }
    expect(findEntry(catalogue, 'USER_INPUT')?.descriptor.states).toContain('PENDING_USER')
    expect(findEntry(catalogue, 'EXTERNAL_REVIEW')?.descriptor.states).toContain('QUEUED_EXTERNALLY')
  })
})

describe('AT-2: built-in fields match core', () => {
  it('AT-2: AUTH_API_CALL and EXTERNAL_REVIEW declare the required and optional fields core reads', async () => {
    const ws = await open(fixtureFiles('workspace-npqs'))

    const auth = findEntry(ws.plugins, 'AUTH_API_CALL')!.descriptor.properties
    expect([...(auth.required ?? [])].sort()).toEqual(['path', 'service_id'])
    expect(memberNames(auth)).toEqual(
      expect.arrayContaining(['service_id', 'path', 'method', 'result_field', 'retain_state']),
    )
    expect(member(auth, 'service_id').type).toBe('string')
    expect(member(auth, 'path').type).toBe('string')
    expect(member(auth, 'method').type).toBe('string')
    expect(member(auth, 'result_field').type).toBe('string')
    expect(member(auth, 'retain_state').type).toBe('boolean')

    const review = findEntry(ws.plugins, 'EXTERNAL_REVIEW')!.descriptor.properties
    expect(review.required).toEqual(['service_id'])
    expect(memberNames(review)).toEqual(
      expect.arrayContaining(['service_id', 'path', 'service_workflow_id', 'reply_command']),
    )
    for (const name of ['service_id', 'path', 'service_workflow_id', 'reply_command']) {
      expect(member(review, name).type, name).toBe('string')
    }
    expect(member(review, 'service_workflow_id').xRef).toEqual({ kind: 'workflow', bundle: { field: 'service_id' } })
  })

  it('AT-2 (Decisions): minLength/minItems, x-requiredWhen, default vs x-prefill and the USER_INPUT form reference', async () => {
    const ws = await open(fixtureFiles('workspace-npqs'))
    const props = (t: string) => findEntry(ws.plugins, t)!.descriptor.properties

    // Required strings carry minLength 1, required arrays minItems 1.
    expect(member(props('AUTH_API_CALL'), 'service_id').minLength).toBe(1)
    expect(member(props('AUTH_API_CALL'), 'path').minLength).toBe(1)
    expect(member(props('EXTERNAL_REVIEW'), 'service_id').minLength).toBe(1)
    expect(member(props('VALUE_WRITER'), 'writes').minItems).toBe(1)
    expect(member(props('REFID_GENERATOR'), 'ids').minItems).toBe(1)

    // EXTERNAL_REVIEW's dispatch fields are required unless replyToken is mapped; reply_command when it is.
    expect(member(props('EXTERNAL_REVIEW'), 'path').requiredWhen).toEqual({ input: 'replyToken', mapped: false })
    expect(member(props('EXTERNAL_REVIEW'), 'service_workflow_id').requiredWhen).toEqual({
      input: 'replyToken',
      mapped: false,
    })
    expect(member(props('EXTERNAL_REVIEW'), 'reply_command').requiredWhen).toEqual({
      input: 'replyToken',
      mapped: true,
    })
    expect(member(props('PAYMENT'), 'amount').requiredWhen).toEqual({ input: 'amount', mapped: false })

    // `default` is the plugin's runtime value; `x-prefill` is what a new step starts with.
    expect(member(props('AUTH_API_CALL'), 'method').default).toBe('POST')
    expect(member(props('AUTH_API_CALL'), 'method').prefill).toBeUndefined()
    expect(member(props('EXTERNAL_REVIEW'), 'path').default).toBeUndefined()
    expect(member(props('EXTERNAL_REVIEW'), 'path').prefill).toBe('/api/v1/internal/cases/{caseId}/flows')
    expect(member(props('AUTH_API_CALL'), 'path').prefill).toBe('/api/v1/callbacks/{callbackToken}')
    expect(member(props('AUTH_API_CALL'), 'service_id').prefill).toBe('tnsw')
    expect(member(props('PAYMENT'), 'currency').prefill).toBe('LKR')
    expect(member(props('EXTERNAL_REVIEW'), 'reply_command').prefill).toBeUndefined()

    // USER_INPUT keeps user_jsonforms_id as an optional form reference; invalid properties are ignored by core.
    const userInput = findEntry(ws.plugins, 'USER_INPUT')!.descriptor
    expect(userInput.properties.required ?? []).not.toContain('user_jsonforms_id')
    expect(member(userInput.properties, 'user_jsonforms_id').xRef).toEqual({ kind: 'generic_template', bundle: null })
    expect(userInput.propertiesInvalid).toBe('ignored')
    expect(findEntry(ws.plugins, 'AUTH_API_CALL')!.descriptor.propertiesInvalid).toBe('parks')
  })
})

describe('AT-N1: a bad descriptor does not break the catalogue', () => {
  it('AT-N1: invalid JSON, an unknown major version and a mismatched task type are each reported and skipped', async () => {
    const files = fixtureFiles('workspace-npqs')
    // Line 4 is missing the comma before it, so the parse error is on line 4.
    files['plugins/A.json'] = '{\n  "schema": "workflow-studio/plugin@1.0",\n  "taskType": "A"\n  "title": "A"\n}\n'
    files['plugins/B.json'] = descriptorText(
      minimalDescriptor('B', { type: 'object', properties: {} }, { schema: 'workflow-studio/plugin@9' }),
    )
    files['plugins/C.json'] = descriptorText(minimalDescriptor('D', { type: 'object', properties: {} }))

    const ws = await open(files)
    const problems = ws.plugins.problems

    expect(problems.map((p) => p.path).sort()).toEqual(['plugins/A.json', 'plugins/B.json', 'plugins/C.json'])
    const byPath = (p: string) => problems.find((x) => x.path === p)!

    expect(byPath('plugins/A.json').code).toBe('invalid_json')
    expect(byPath('plugins/A.json').line).toBe(4)
    expect(byPath('plugins/A.json').message).not.toBe('')

    expect(byPath('plugins/B.json').code).toBe('unknown_schema_version')
    expect(byPath('plugins/B.json').message).toMatch(/9/)

    expect(byPath('plugins/C.json').code).toBe('task_type_mismatch')
    expect(byPath('plugins/C.json').message).toMatch(/\bC\b/)
    expect(byPath('plugins/C.json').message).toMatch(/\bD\b/)

    const taskTypes = ws.plugins.entries.map((e) => e.descriptor.taskType)
    expect([...taskTypes].sort()).toEqual([...BUILTIN_TASK_TYPES].sort())
    for (const t of ['A', 'B', 'C', 'D']) expect(findEntry(ws.plugins, t), t).toBeUndefined()
    for (const e of ws.plugins.entries) expect(e.origin.kind, e.descriptor.taskType).toBe('builtin')
  })
})

describe('AT-N4: an unsupported schema keyword is reported, not silently honoured or fatal', () => {
  it('AT-N4: `pattern` loads with a warning naming it, and a value not matching it gives no problem', async () => {
    const files = fixtureFiles('workspace-npqs')
    files['plugins/PATTERNED_CALL.json'] = descriptorText(
      minimalDescriptor('PATTERNED_CALL', {
        type: 'object',
        required: ['path'],
        properties: { path: { type: 'string', pattern: '^/' } },
      }),
    )
    addStep(files, 'npqs', 'npqs_patterned/call.json', {
      id: 'npqs-patterned--call',
      task_type: 'PATTERNED_CALL',
      plugin_properties: { path: 'no-leading-slash' },
    })

    const ws = await open(files)

    expect(ws.plugins.problems).toEqual([])
    const entry = findEntry(ws.plugins, 'PATTERNED_CALL')
    expect(entry).toBeDefined()
    expect(entry!.origin).toEqual({ kind: 'workspace', path: 'plugins/PATTERNED_CALL.json', overridesBuiltin: false })

    const warnings = entry!.warnings.filter((w) => w.code === 'unsupported_keyword')
    expect(warnings).toHaveLength(1)
    expect(warnings[0].keyword).toBe('pattern')
    expect(warnings[0].path).toBe('plugins/PATTERNED_CALL.json')
    expect(warnings[0].pointer.startsWith('/properties/properties/path')).toBe(true)
    expect(warnings[0].message).toMatch(/pattern/)
    expect(entry!.warnings).toHaveLength(1)

    // The keyword is ignored: it is not kept on the schema and the check doesn't apply it.
    expect(member(entry!.descriptor.properties, 'path')).not.toHaveProperty('pattern')
    const { step } = stepOf(ws, 'npqs', 'npqs-patterned--call')
    expect(checkPluginProperties(step, ws.plugins)).toEqual([])
  })
})
