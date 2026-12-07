// @vitest-environment node
// Fixtures (see each SOURCES.md): test/fixtures/acceptance/workspace-npqs, workspace-tnsw-npqs, workspace-trade-split
// and workspace-npqs-apply, each loaded into a memory store through openWorkspace.
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace, type Workspace } from '@/domain/workspace'
import { buildReferenceIndex } from '@/domain/references'
import { findEntry, pluginUsage } from '@/domain/plugins/catalogue'
import { checkPluginProperties, describeStep, inputsOfNode, type StepDescription } from '@/domain/plugins/step'
import type { StepTemplate, WorkflowNode } from '@/domain/artifacts/types'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import {
  addStep,
  builtinDescriptor,
  descriptorText,
  minimalDescriptor,
  NOTIFY_DECISION,
  NOTIFY_DECISION_ID,
  stepOf,
} from '@/test/acceptance/pluginFixtures'

async function open(files: Record<string, string>): Promise<Workspace> {
  return openWorkspace(createMemoryStore(files))
}

function field(d: StepDescription, name: string) {
  const f = d.fields.find((x) => x.name === name)
  expect(f, `field ${name}`).toBeDefined()
  return f!
}

describe('AT-3: describe a step with a descriptor', () => {
  it('AT-3: npqs-sample-draw--notify-decision is AUTH_API_CALL with service_id and path present, method absent, no problems', async () => {
    const ws = await open(fixtureFiles('workspace-npqs'))
    const { step } = stepOf(ws, 'npqs', NOTIFY_DECISION_ID)

    const d = describeStep(step, ws.plugins)

    expect(d.opaque).toBe(false)
    expect(d.taskType).toBe('AUTH_API_CALL')
    expect(d.entry?.descriptor.taskType).toBe('AUTH_API_CALL')
    expect(d.entry?.origin.kind).toBe('builtin')

    expect(field(d, 'service_id')).toMatchObject({
      pointer: '/plugin_properties/service_id',
      required: true,
      present: true,
      value: 'tnsw',
    })
    expect(field(d, 'path')).toMatchObject({
      pointer: '/plugin_properties/path',
      required: true,
      present: true,
      value: '/api/v1/callbacks/{callbackToken}',
    })
    const method = field(d, 'method')
    expect(method).toMatchObject({ pointer: '/plugin_properties/method', required: false, present: false })
    expect(method.value).toBeUndefined()

    expect(d.undeclared).toEqual([])
    expect(checkPluginProperties(step, ws.plugins)).toEqual([])
  })
})

describe('AT-4: property problems carry a pointer', () => {
  it('AT-4: missing service_id, non-string path and non-boolean retain_state are the only problems; extra_flag is undeclared', async () => {
    const files = fixtureFiles('workspace-npqs')
    const original = JSON.parse(files[NOTIFY_DECISION]) as Record<string, unknown>
    files[NOTIFY_DECISION] =
      JSON.stringify({ ...original, plugin_properties: { path: 7, retain_state: 'yes', extra_flag: true } }, null, 2) +
      '\n'
    const ws = await open(files)
    const { artifact, step } = stepOf(ws, 'npqs', NOTIFY_DECISION_ID)
    expect(artifact.loadError).toBeNull()

    const problems = checkPluginProperties(step, ws.plugins)
    expect(problems.map((p) => ({ code: p.code, pointer: p.pointer }))).toEqual([
      { code: 'missing_required', pointer: '/plugin_properties/service_id' },
      { code: 'wrong_type', pointer: '/plugin_properties/path' },
      { code: 'wrong_type', pointer: '/plugin_properties/retain_state' },
    ])
    expect(problems[1].expected).toBe('string')
    expect(problems[2].expected).toBe('boolean')
    for (const p of problems) expect(p.message).not.toBe('')

    const d = describeStep(step, ws.plugins)
    expect(d.undeclared).toEqual([{ name: 'extra_flag', pointer: '/plugin_properties/extra_flag', value: true }])
    expect(field(d, 'path')).toMatchObject({ present: true, value: 7 })
    expect(field(d, 'service_id')).toMatchObject({ present: false, required: true })
  })
})

describe('AT-5: a cross-bundle reference resolves through x-ref', () => {
  it('AT-5: officer_draw links /plugin_properties/service_workflow_id to workflow npqs_visual_sample_draw in bundle npqs', async () => {
    const ws = await open(fixtureFiles('workspace-tnsw-npqs'))
    const { artifact } = stepOf(ws, 'tnsw', 'npqs-visual-sample-draw--officer-draw')

    const index = buildReferenceIndex(ws)
    const refs = index.outgoing(artifact.ref)

    expect(refs).toHaveLength(1)
    const ref = refs[0]
    expect(ref.pointer).toBe('/plugin_properties/service_workflow_id')
    expect(ref.pointers).toEqual(['/plugin_properties/service_workflow_id'])
    expect(ref.targetId).toBe('npqs_visual_sample_draw')
    expect(ref.targetKinds).toEqual(['workflow'])
    expect(ref.targetBundle).toBe('npqs')
    expect(ref.target).not.toBeNull()
    expect(ref.target).toMatchObject({ bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw' })
    expect(findArtifact(ws, ref.target!)?.path).toBe('npqs/npqs_visual_sample_draw/workflow.json')

    // One reference index: the link is seen from the target's side too, and isn't dangling.
    const incoming = index.incoming(ref.target!)
    expect(incoming.filter((r) => r.from.id === 'npqs-visual-sample-draw--officer-draw')).toHaveLength(1)
    expect(index.dangling.filter((r) => r.from.id === 'npqs-visual-sample-draw--officer-draw')).toEqual([])
  })
})

describe('AT-6: a step with no descriptor is opaque', () => {
  it('AT-6: trade-prepare-split-items--transform has no descriptor, one undeclared value, no problems, and is listed as undescribed', async () => {
    const ws = await open(fixtureFiles('workspace-trade-split'))
    const { artifact, step } = stepOf(ws, 'tnsw', 'trade-prepare-split-items--transform')

    const d = describeStep(step, ws.plugins)
    expect(d.entry).toBeNull()
    expect(d.opaque).toBe(true)
    expect(d.taskType).toBe('HSCODE_SPLIT_BUILDER')
    expect(d.fields).toEqual([])
    expect(d.undeclared).toEqual([{ name: null, pointer: '/plugin_properties', value: step.plugin_properties }])
    expect(d.undeclared[0].value).toHaveProperty('mappings')

    expect(checkPluginProperties(step, ws.plugins)).toEqual([])

    expect(ws.plugins.problems).toEqual([])
    expect(pluginUsage(ws).undescribed).toEqual([{ taskType: 'HSCODE_SPLIT_BUILDER', steps: [artifact.ref] }])
  })
})

describe('AT-8: custom and built-in are treated the same', () => {
  /** The description with the descriptor's identity (task type, title, origin) blanked out. */
  function anonymised(d: StepDescription): unknown {
    expect(d.entry).not.toBeNull()
    return {
      ...d,
      taskType: null,
      entry: { ...d.entry!, origin: null, descriptor: { ...d.entry!.descriptor, taskType: null, title: null } },
    }
  }

  async function bothSteps(pluginProperties?: Record<string, unknown>) {
    const files = fixtureFiles('workspace-npqs')
    files['plugins/MY_API_CALL.json'] = descriptorText({
      ...builtinDescriptor('AUTH_API_CALL'),
      taskType: 'MY_API_CALL',
      title: 'My API call',
    })
    const notify = JSON.parse(files[NOTIFY_DECISION]) as Record<string, unknown>
    if (pluginProperties) {
      notify.plugin_properties = pluginProperties
      files[NOTIFY_DECISION] = JSON.stringify(notify, null, 2) + '\n'
    }
    addStep(files, 'npqs', 'npqs_copy/notify.json', { ...notify, id: 'npqs-copy--notify', task_type: 'MY_API_CALL' })
    const ws = await open(files)
    return {
      ws,
      builtin: stepOf(ws, 'npqs', NOTIFY_DECISION_ID).step,
      custom: stepOf(ws, 'npqs', 'npqs-copy--notify').step,
    }
  }

  it('AT-8: a copy of AUTH_API_CALL as workspace descriptor MY_API_CALL describes and checks the copied step identically', async () => {
    const { ws, builtin, custom } = await bothSteps()
    expect(ws.plugins.problems).toEqual([])
    expect(findEntry(ws.plugins, 'MY_API_CALL')?.origin).toEqual({
      kind: 'workspace',
      path: 'plugins/MY_API_CALL.json',
      overridesBuiltin: false,
    })

    const a = describeStep(builtin, ws.plugins)
    const b = describeStep(custom, ws.plugins)
    expect(a.entry?.descriptor.taskType).toBe('AUTH_API_CALL')
    expect(b.entry?.descriptor.taskType).toBe('MY_API_CALL')
    expect(b.entry?.descriptor.title).toBe('My API call')
    expect(b.entry?.origin.kind).toBe('workspace')
    expect(anonymised(b)).toEqual(anonymised(a))
    expect(checkPluginProperties(custom, ws.plugins)).toEqual(checkPluginProperties(builtin, ws.plugins))
    expect(checkPluginProperties(custom, ws.plugins)).toEqual([])
  })

  it("AT-8: with AT-4's broken plugin_properties both steps give the same description and the same problems", async () => {
    const { ws, builtin, custom } = await bothSteps({ path: 7, retain_state: 'yes', extra_flag: true })

    expect(anonymised(describeStep(custom, ws.plugins))).toEqual(anonymised(describeStep(builtin, ws.plugins)))
    const problems = checkPluginProperties(builtin, ws.plugins)
    expect(problems).toHaveLength(3)
    expect(checkPluginProperties(custom, ws.plugins)).toEqual(problems)
  })
})

describe('Design: dual-mode EXTERNAL_REVIEW (a `?`-mapped replyToken)', () => {
  // Fixture: test/fixtures/acceptance/workspace-npqs-apply, byte copies of one-trade-artifacts@8ac83a47
  // tnsw/npqs/1-apply/workflow.json (node officer_review maps "agency_token?": "replyToken") and reviewerinput.json.
  async function load() {
    const ws = await open(fixtureFiles('workspace-npqs-apply'))
    const wf = findArtifact(ws, { bundle: 'tnsw', kind: 'workflow', id: 'npqs-apply-phyto-cert' })
    if (wf?.model?.kind !== 'workflow') throw new Error('workflow npqs-apply-phyto-cert did not load')
    const node = wf.model.value.nodes.find((n) => n.id === 'officer_review')!
    expect(node).toBeDefined()
    const { step } = stepOf(ws, 'tnsw', 'npqs-apply-phyto-cert--external-review')
    return { ws, node, step }
  }

  function without(step: StepTemplate, member: string): StepTemplate {
    const props = { ...(step.plugin_properties as Record<string, unknown>) }
    delete props[member]
    return { ...step, plugin_properties: props as StepTemplate['plugin_properties'] }
  }

  function withMapping(node: WorkflowNode, mapping: Record<string, string>): WorkflowNode {
    return { ...node, input_mapping: mapping }
  }

  it('Design D-1: inputsOfNode reads replyToken as maybe and submission as always', async () => {
    const { node } = await load()
    const inputs = inputsOfNode(node)
    expect(inputs.get('replyToken')).toBe('maybe')
    expect(inputs.get('submission')).toBe('always')
    expect(inputs.has('payload')).toBe(false)
  })

  it("Design D-1: the intact step has no problems with the node's inputs", async () => {
    const { ws, node, step } = await load()
    expect(checkPluginProperties(step, ws.plugins, inputsOfNode(node))).toEqual([])
  })

  it('Design D-1: deleting path or reply_command gives missing_required_when with certain: false', async () => {
    const { ws, node, step } = await load()
    const inputs = inputsOfNode(node)

    expect(checkPluginProperties(without(step, 'path'), ws.plugins, inputs)).toEqual([
      expect.objectContaining({
        code: 'missing_required_when',
        pointer: '/plugin_properties/path',
        certain: false,
        condition: { input: 'replyToken', mapped: false },
      }),
    ])
    expect(checkPluginProperties(without(step, 'reply_command'), ws.plugins, inputs)).toEqual([
      expect.objectContaining({
        code: 'missing_required_when',
        pointer: '/plugin_properties/reply_command',
        certain: false,
        condition: { input: 'replyToken', mapped: true },
      }),
    ])
  })

  it('Design D-1: a plain agency_token key makes reply_command certain and path not required', async () => {
    const { ws, node, step } = await load()
    const mapping = { ...(node.input_mapping as Record<string, string>) }
    delete mapping['agency_token?']
    mapping['agency_token'] = 'replyToken'
    const inputs = inputsOfNode(withMapping(node, mapping))
    expect(inputs.get('replyToken')).toBe('always')

    expect(checkPluginProperties(without(step, 'reply_command'), ws.plugins, inputs)).toEqual([
      expect.objectContaining({
        code: 'missing_required_when',
        pointer: '/plugin_properties/reply_command',
        certain: true,
      }),
    ])
    expect(checkPluginProperties(without(step, 'path'), ws.plugins, inputs)).toEqual([])
  })

  it('Design D-1: an `?!` key counts as maybe, like `?`', async () => {
    const { node } = await load()
    const mapping = { ...(node.input_mapping as Record<string, string>) }
    delete mapping['agency_token?']
    mapping['agency_token?!'] = 'replyToken'
    expect(inputsOfNode(withMapping(node, mapping)).get('replyToken')).toBe('maybe')
  })

  it('Design D-1: with replyToken unmapped, path is certain and reply_command not required', async () => {
    const { ws, node, step } = await load()
    const mapping = { ...(node.input_mapping as Record<string, string>) }
    delete mapping['agency_token?']
    const inputs = inputsOfNode(withMapping(node, mapping))
    expect(inputs.has('replyToken')).toBe(false)

    expect(checkPluginProperties(without(step, 'path'), ws.plugins, inputs)).toEqual([
      expect.objectContaining({ code: 'missing_required_when', pointer: '/plugin_properties/path', certain: true }),
    ])
    expect(checkPluginProperties(without(step, 'reply_command'), ws.plugins, inputs)).toEqual([])
  })

  it('Design D-1: without inputs, conditional requirements are not evaluated', async () => {
    const { ws, step } = await load()
    expect(checkPluginProperties(without(without(step, 'path'), 'reply_command'), ws.plugins)).toEqual([])
  })
})

describe('Design: an x-ref or x-requiredWhen with an unknown member is dropped whole', () => {
  it('Design D-2: each malformed keyword gives one warning, no condition and no reference; a valid one still applies', async () => {
    const files = fixtureFiles('workspace-npqs')
    files['plugins/DROPPER.json'] = descriptorText(
      minimalDescriptor('DROPPER', {
        type: 'object',
        properties: {
          token_field: {
            type: 'string',
            'x-requiredWhen': { input: 'replyToken', mapped: false, extra: 1 },
          },
          control: { type: 'string', 'x-requiredWhen': { input: 'replyToken', mapped: false } },
          target: { type: 'string', 'x-ref': { kind: 'workflow', bundle: 'npqs', weight: 2 } },
        },
      }),
    )
    addStep(files, 'npqs', 'npqs_dropper/step.json', {
      id: 'npqs-dropper--step',
      task_type: 'DROPPER',
      plugin_properties: { target: 'npqs_visual_sample_draw' },
    })
    const ws = await open(files)
    const entry = findEntry(ws.plugins, 'DROPPER')
    expect(entry).toBeDefined()
    expect(ws.plugins.problems).toEqual([])

    expect(entry!.warnings.filter((w) => w.pointer.includes('/token_field/x-requiredWhen'))).toHaveLength(1)
    expect(entry!.warnings.filter((w) => w.pointer.includes('/target/x-ref'))).toHaveLength(1)
    expect(entry!.warnings).toHaveLength(2)

    const { artifact, step } = stepOf(ws, 'npqs', 'npqs-dropper--step')
    const d = describeStep(step, ws.plugins)
    expect(field(d, 'token_field').requiredWhen).toBeNull()
    expect(field(d, 'token_field').schema.requiredWhen).toBeUndefined()
    expect(field(d, 'target').schema.xRef).toBeUndefined()
    expect(field(d, 'control').requiredWhen).toEqual({ input: 'replyToken', mapped: false })

    expect(checkPluginProperties(step, ws.plugins, new Map())).toEqual([
      expect.objectContaining({ code: 'missing_required_when', pointer: '/plugin_properties/control', certain: true }),
    ])
    expect(buildReferenceIndex(ws).outgoing(artifact.ref)).toEqual([])
  })
})

describe('Decisions: minLength and minItems have their own problem codes', () => {
  it('Decision: an empty required string is too_short and an empty required array is too_few_items', async () => {
    const ws = await open(fixtureFiles('workspace-npqs'))
    const authStep: StepTemplate = {
      id: 'x--auth',
      task_type: 'AUTH_API_CALL',
      plugin_properties: { service_id: '', path: '/api/v1/callbacks/{callbackToken}' },
    }
    expect(checkPluginProperties(authStep, ws.plugins)).toEqual([
      expect.objectContaining({ code: 'too_short', pointer: '/plugin_properties/service_id', expected: 1 }),
    ])

    const writerStep: StepTemplate = { id: 'x--writer', task_type: 'VALUE_WRITER', plugin_properties: { writes: [] } }
    expect(checkPluginProperties(writerStep, ws.plugins)).toEqual([
      expect.objectContaining({ code: 'too_few_items', pointer: '/plugin_properties/writes', expected: 1 }),
    ])

    // A value outside an enum (NOTIFICATION channel) is not_in_enum.
    const notifyStep: StepTemplate = {
      id: 'x--notify',
      task_type: 'NOTIFICATION',
      plugin_properties: { channel: 'fax' },
    }
    expect(checkPluginProperties(notifyStep, ws.plugins)).toEqual([
      expect.objectContaining({ code: 'not_in_enum', pointer: '/plugin_properties/channel' }),
    ])
  })
})
