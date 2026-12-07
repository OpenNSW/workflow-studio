// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, type Workspace } from '@/domain/workspace'
import { buildReferenceIndex } from '@/domain/references'
import type { Artifact, StepTemplate, WorkflowNode } from '@/domain/artifacts/types'
import { checkPluginProperties, describeStep, inputsOfNode, pluginReferenceSource } from '@/domain/plugins/step'

const descriptor = (taskType: string, properties: object): string =>
  JSON.stringify({
    schema: 'workflow-studio/plugin@1.0',
    taskType,
    title: taskType,
    source: 's',
    mode: 'sync',
    outputNamespace: 'optional',
    properties,
  })

const CUSTOM = descriptor('CUSTOM', {
  type: 'object',
  required: ['name', 'ghost'],
  properties: {
    name: { type: 'string', minLength: 1 },
    flag: { type: 'boolean' },
  },
})
const LINKS = descriptor('LINKS', {
  type: 'object',
  properties: {
    service: { type: 'string' },
    wf: { type: 'string', 'x-ref': { kind: 'workflow', bundle: '${service}' } },
    own: { type: 'string', 'x-ref': { kind: 'workflow' } },
    lit: { type: 'string', 'x-ref': { kind: 'html_template', bundle: 'other' } },
    list: { type: 'array', items: { type: 'string', 'x-ref': { kind: 'workflow' } } },
  },
  additionalProperties: { type: 'object', properties: { id: { type: 'string', 'x-ref': { kind: 'workflow' } } } },
})

async function open(steps: Record<string, unknown>[]): Promise<Workspace> {
  const files: Record<string, string> = {
    'plugins/CUSTOM.json': CUSTOM,
    'plugins/LINKS.json': LINKS,
    'b/manifest.json': JSON.stringify({
      artifacts: [
        ...steps.map((s) => ({ id: s.id, kind: 'subtask_template', version: '', path: `${String(s.id)}.json` })),
        { id: 'w1', kind: 'workflow', version: '', path: 'w1.json' },
        { id: 'w2', kind: 'workflow', version: '', path: 'w2.json' },
      ],
    }),
    'b/w1.json': JSON.stringify({ id: 'w1', nodes: [], edges: [] }),
    'b/w2.json': JSON.stringify({ id: 'w2', nodes: [], edges: [] }),
    'c/manifest.json': JSON.stringify({ artifacts: [{ id: 'w3', kind: 'workflow', version: '', path: 'w3.json' }] }),
    'c/w3.json': JSON.stringify({ id: 'w3', nodes: [], edges: [] }),
  }
  for (const s of steps) files[`b/${String(s.id)}.json`] = JSON.stringify(s)
  return openWorkspace(createMemoryStore(files))
}
const stepsOf = (ws: Workspace): Artifact[] => ws.bundles[0].artifacts.filter((a) => a.ref.kind === 'subtask_template')
const stepModel = (a: Artifact): StepTemplate => {
  if (a.model?.kind !== 'subtask_template') throw new Error('not a step')
  return a.model.value
}

describe('describeStep', () => {
  it('lists declared fields in order with presence and values, and keeps undeclared members', async () => {
    const ws = await open([{ id: 's', task_type: 'CUSTOM', plugin_properties: { flag: true, extra: [1] } }])
    const d = describeStep(stepModel(stepsOf(ws)[0]), ws.plugins)
    expect(d.opaque).toBe(false)
    expect(d.fields.map((f) => [f.name, f.present, f.required])).toEqual([
      ['name', false, true],
      ['flag', true, false],
      ['ghost', false, true],
    ])
    expect(d.fields[1]).toMatchObject({ value: true, pointer: '/plugin_properties/flag', declaredBy: 'properties' })
    expect(d.undeclared).toEqual([{ name: 'extra', pointer: '/plugin_properties/extra', value: [1] }])
  })

  it('reads an absent or null plugin_properties as an empty object', async () => {
    const ws = await open([
      { id: 's1', task_type: 'CUSTOM' },
      { id: 's2', task_type: 'CUSTOM', plugin_properties: null },
    ])
    for (const a of stepsOf(ws)) {
      const d = describeStep(stepModel(a), ws.plugins)
      expect(d.undeclared).toEqual([])
      expect(d.fields.every((f) => !f.present)).toBe(true)
    }
  })

  it('keeps a non-object value as one undeclared member without a name and gives one wrong_type', async () => {
    const ws = await open([{ id: 's', task_type: 'CUSTOM', plugin_properties: 'oops' }])
    const step = stepModel(stepsOf(ws)[0])
    expect(describeStep(step, ws.plugins).undeclared).toEqual([
      { name: null, pointer: '/plugin_properties', value: 'oops' },
    ])
    expect(checkPluginProperties(step, ws.plugins)).toEqual([
      expect.objectContaining({ code: 'wrong_type', pointer: '/plugin_properties', expected: 'object' }),
    ])
  })

  it('is opaque for an unknown task type, a missing one and a null one', async () => {
    const ws = await open([
      { id: 's1', task_type: 'NOPE', plugin_properties: { a: 1 } },
      { id: 's2' },
      { id: 's3', task_type: null, plugin_properties: {} },
    ])
    const [a, b, c] = stepsOf(ws).map((x) => describeStep(stepModel(x), ws.plugins))
    expect(a).toMatchObject({ opaque: true, taskType: 'NOPE', entry: null, fields: [] })
    expect(a.undeclared).toEqual([{ name: null, pointer: '/plugin_properties', value: { a: 1 } }])
    expect(b).toMatchObject({ opaque: true, taskType: null, undeclared: [] })
    expect(c).toMatchObject({ opaque: true, taskType: null })
    for (const x of stepsOf(ws)) expect(checkPluginProperties(stepModel(x), ws.plugins)).toEqual([])
  })

  it('turns members covered by additionalProperties into fields', async () => {
    const ws = await open([{ id: 's', task_type: 'LINKS', plugin_properties: { custom: { id: 'w1' } } }])
    const d = describeStep(stepModel(stepsOf(ws)[0]), ws.plugins)
    expect(d.fields.find((f) => f.name === 'custom')).toMatchObject({
      declaredBy: 'additionalProperties',
      present: true,
    })
    expect(d.undeclared).toEqual([])
  })
})

describe('checkPluginProperties', () => {
  it('reports problems with pointers for a step with a descriptor', async () => {
    const ws = await open([{ id: 's', task_type: 'CUSTOM', plugin_properties: { name: '', flag: 'x' } }])
    expect(checkPluginProperties(stepModel(stepsOf(ws)[0]), ws.plugins).map((p) => [p.code, p.pointer])).toEqual([
      ['too_short', '/plugin_properties/name'],
      ['wrong_type', '/plugin_properties/flag'],
      ['missing_required', '/plugin_properties/ghost'],
    ])
  })
})

describe('inputsOfNode', () => {
  const node = (input_mapping: unknown): WorkflowNode => ({ id: 'n', type: 'TASK', input_mapping })

  it('takes the first dot segment of each mapped value', () => {
    expect([...inputsOfNode(node({ a: 'submission.x.y', b: 'token' }))]).toEqual([
      ['submission', 'always'],
      ['token', 'always'],
    ])
  })

  it('reads ? and ?! keys as maybe, and a plain key as always even when it comes later', () => {
    const m = inputsOfNode(node({ 'a?': 'x', 'b?!': 'y', 'c?': 'z', c: 'z' }))
    expect(m.get('x')).toBe('maybe')
    expect(m.get('y')).toBe('maybe')
    expect(m.get('z')).toBe('always')
  })

  it('keeps a plain key as always when a ? key follows', () => {
    expect(inputsOfNode(node({ c: 'z', 'c2?': 'z' })).get('z')).toBe('always')
  })

  it('is empty without an object mapping and skips non-string and empty targets', () => {
    expect(inputsOfNode({ id: 'n', type: 'TASK' }).size).toBe(0)
    expect(inputsOfNode(node([])).size).toBe(0)
    expect(inputsOfNode(node({ a: 3, b: '', c: '.x' })).size).toBe(0)
  })
})

describe('pluginReferenceSource', () => {
  it('links x-ref strings with the bundle from a sibling, a literal or the step’s own, merged per target', async () => {
    const ws = await open([
      {
        id: 's',
        task_type: 'LINKS',
        plugin_properties: {
          service: 'c',
          wf: 'w3',
          own: 'w1',
          lit: 'tpl',
          list: ['w1', 'w2', 'w1'],
          extra: { id: 'w2' },
        },
      },
    ])
    const artifact = stepsOf(ws)[0]
    const raws = pluginReferenceSource(ws.plugins)(artifact)
    expect(raws.map((r) => [r.targetId, r.targetBundle, r.pointers])).toEqual([
      ['w3', 'c', ['/plugin_properties/wf']],
      ['w1', undefined, ['/plugin_properties/own', '/plugin_properties/list/0', '/plugin_properties/list/2']],
      ['tpl', 'other', ['/plugin_properties/lit']],
      ['w2', undefined, ['/plugin_properties/list/1', '/plugin_properties/extra/id']],
    ])
    const refs = buildReferenceIndex(ws).outgoing(artifact.ref)
    expect(refs.find((r) => r.targetId === 'w3')?.target).toMatchObject({ bundle: 'c', id: 'w3' })
    expect(refs.find((r) => r.targetId === 'w1')?.target).toMatchObject({ bundle: 'b' })
    expect(refs.find((r) => r.targetId === 'tpl')?.target).toBeNull()
    expect(buildReferenceIndex(ws).dangling.map((r) => r.targetId)).toEqual(['tpl'])
  })

  it('gives an unknown bundle (always dangling) when the sibling is missing, empty or not a string', async () => {
    for (const service of [undefined, '', 3]) {
      const ws = await open([{ id: 's', task_type: 'LINKS', plugin_properties: { service, wf: 'w1' } }])
      const [ref] = buildReferenceIndex(ws).outgoing(stepsOf(ws)[0].ref)
      expect(ref.targetBundle, String(service)).toBeNull()
      expect(ref.target).toBeNull()
    }
  })

  it('yields nothing for a step without a descriptor, without properties, or that is not a step', async () => {
    const ws = await open([
      { id: 's1', task_type: 'NOPE', plugin_properties: { wf: 'w1' } },
      { id: 's2', task_type: 'LINKS' },
    ])
    const source = pluginReferenceSource(ws.plugins)
    for (const a of stepsOf(ws)) expect(source(a)).toEqual([])
    expect(source(ws.bundles[0].artifacts.find((a) => a.ref.kind === 'workflow') as Artifact)).toEqual([])
  })

  it('is used by default and replaceable through options.sources', async () => {
    const ws = await open([{ id: 's', task_type: 'LINKS', plugin_properties: { own: 'w1' } }])
    const ref = stepsOf(ws)[0].ref
    expect(buildReferenceIndex(ws).outgoing(ref)).toHaveLength(1)
    expect(buildReferenceIndex(ws, new Map(), { sources: [] }).outgoing(ref)).toEqual([])
  })
})
