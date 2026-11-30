// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { KIND_RULES } from '@/domain/artifacts/kinds'
import { checkModelValue, detectGenericShape, loadErrorFromParse, parseArtifact } from '@/domain/artifacts/parse'
import { checkBeforeSave } from '@/domain/checkBeforeSave'

const WORKFLOW = '{"id": "w", "nodes": [], "edges": []}'

describe('detectGenericShape', () => {
  it('checks sections, schema, template and the notification keys in that order', () => {
    expect(detectGenericShape({ sections: {}, schema: {} })).toBe('render_config')
    expect(detectGenericShape({ schema: {}, template: 'x' })).toBe('form')
    expect(detectGenericShape({ template: 'x', subject: 's' })).toBe('markdown')
    expect(detectGenericShape({ subject: 's' })).toBe('notification')
    expect(detectGenericShape({ body: 'b' })).toBe('notification')
    expect(detectGenericShape({ html_body: 'b' })).toBe('notification')
    expect(detectGenericShape({ other: 1 })).toBe('unknown')
  })

  it('is unknown for a template that is not a string and for non-objects', () => {
    expect(detectGenericShape({ template: 1 })).toBe('unknown')
    expect(detectGenericShape([])).toBe('unknown')
    expect(detectGenericShape('x')).toBe('unknown')
    expect(detectGenericShape(null)).toBe('unknown')
  })
})

describe('parseArtifact', () => {
  it('parses a workflow', () => {
    const r = parseArtifact('workflow', 'b/w.json', WORKFLOW)
    expect(r).toMatchObject({ model: { kind: 'workflow', value: { id: 'w' } } })
  })

  it.each([
    ['not an object', '[]', 'must be an object'],
    ['no id', '{"nodes": [], "edges": []}', 'id must be a non-empty string'],
    ['empty id', '{"id": "", "nodes": [], "edges": []}', 'id must be a non-empty string'],
    ['numeric id', '{"id": 1, "nodes": [], "edges": []}', 'id must be a non-empty string'],
    ['no nodes', '{"id": "w", "edges": []}', 'nodes must be an array'],
    ['no edges', '{"id": "w", "nodes": []}', 'edges must be an array'],
  ])('refuses a workflow that is %s', (_name, text, message) => {
    const r = parseArtifact('workflow', 'b/w.json', text)
    expect(r).toMatchObject({ error: { code: 'invalid_artifact' } })
    expect('error' in r && r.error.message).toContain('b/w.json')
    expect('error' in r && r.error.message).toContain(message)
  })

  it('requires an id for task and subtask templates', () => {
    expect(parseArtifact('task_template', 'b/t.json', '{"id": "t"}')).toMatchObject({
      model: { kind: 'task_template' },
    })
    expect(parseArtifact('subtask_template', 'b/s.json', '{"id": "s"}')).toMatchObject({
      model: { kind: 'subtask_template' },
    })
    expect(parseArtifact('task_template', 'b/t.json', '{}')).toMatchObject({ error: { code: 'invalid_artifact' } })
    expect(parseArtifact('subtask_template', 'b/s.json', '[]')).toMatchObject({ error: { code: 'invalid_artifact' } })
  })

  it('accepts any JSON as a generic template, with or without id, and sets its shape', () => {
    expect(parseArtifact('generic_template', 'b/g.json', '{"subject": "s"}')).toMatchObject({
      model: { kind: 'generic_template', shape: 'notification' },
    })
    expect(parseArtifact('generic_template', 'b/g.json', '[1]')).toMatchObject({ model: { shape: 'unknown' } })
  })

  it('requires static data to be an object with a data member', () => {
    expect(parseArtifact('static_data', 'b/d.json', '{"data": []}')).toMatchObject({ model: { kind: 'static_data' } })
    expect(parseArtifact('static_data', 'b/d.json', '{"data": null}')).toMatchObject({ model: { kind: 'static_data' } })
    expect(parseArtifact('static_data', 'b/d.json', '{}')).toMatchObject({ error: { code: 'invalid_artifact' } })
    expect(parseArtifact('static_data', 'b/d.json', '[]')).toMatchObject({ error: { code: 'invalid_artifact' } })
  })

  it('keeps an html template as text, even when it is not valid JSON', () => {
    expect(parseArtifact('html_template', 'b/p.gohtml', '<p>{{ .x }}</p>')).toEqual({
      model: { kind: 'html_template', text: '<p>{{ .x }}</p>' },
      problems: [],
    })
  })

  it('keeps an unknown kind as JSON when its file is .json and as text otherwise', () => {
    expect(parseArtifact('future_kind', 'b/f.json', '{"a": 1}')).toEqual({
      model: { kind: 'opaque_json', value: { a: 1 } },
      problems: [],
    })
    expect(parseArtifact('future_kind', 'b/f.md', '# hi')).toEqual({
      model: { kind: 'opaque_text', text: '# hi' },
      problems: [],
    })
    expect(parseArtifact('future_kind', 'b/f.json', '{')).toMatchObject({ error: { code: 'invalid_json' } })
  })

  it('never loads a known JSON kind as opaque', () => {
    for (const [kind, rules] of Object.entries(KIND_RULES)) {
      if (rules.format !== 'json') continue
      const r = parseArtifact(kind, 'b/f.json', '{"id": "x", "data": 1, "nodes": [], "edges": []}')
      expect(r).toMatchObject({ model: { kind } })
    }
  })

  it('names the file, line and column of a JSON error', () => {
    const r = parseArtifact('workflow', 'b/w.json', '{\n  "id": ]\n}')
    if (!('error' in r)) throw new Error('error expected')
    expect(r.error).toMatchObject({ code: 'invalid_json', line: 2 })
    expect(r.error.message).toMatch(/^b\/w\.json: .* \(line 2, column \d+\)$/)
  })

  it('reports a duplicate key', () => {
    expect(parseArtifact('workflow', 'b/w.json', '{"id": "a", "id": "b"}')).toMatchObject({
      error: { code: 'duplicate_key' },
    })
  })

  it('refuses a byte-order mark', () => {
    expect(parseArtifact('workflow', 'b/w.json', `\uFEFF${WORKFLOW}`)).toMatchObject({
      error: { code: 'invalid_json' },
    })
  })
})

const message = (kind: string, text: string): string => {
  const r = parseArtifact(kind, 'b/f.json', text)
  if (!('error' in r)) throw new Error('error expected')
  expect(r.error.code).toBe('invalid_artifact')
  return r.error.message
}

const wf = (extra: Record<string, unknown>): string => JSON.stringify({ id: 'w', nodes: [], edges: [], ...extra })

describe('parseArtifact member types', () => {
  it.each([
    ['nodes: [null]', wf({ nodes: [null] }), '/nodes/0 must be an object'],
    ['a node that is an array', wf({ nodes: [[]] }), '/nodes/0 must be an object'],
    ['a node that is a string', wf({ nodes: ['a'] }), '/nodes/0 must be an object'],
    ['a node without an id', wf({ nodes: [{ type: 'TASK' }] }), '/nodes/0/id must be a string'],
    ['a node with a numeric id', wf({ nodes: [{ id: 1, type: 'TASK' }] }), '/nodes/0/id must be a string'],
    ['a node without a type', wf({ nodes: [{ id: 'a' }] }), '/nodes/0/type must be a string'],
    [
      'a node with a numeric task_template_id',
      wf({
        nodes: [
          { id: 'a', type: 'TASK' },
          { id: 'b', type: 'TASK', task_template_id: 3 },
        ],
      }),
      '/nodes/1/task_template_id must be a string or null',
    ],
    ['an edge that is null', wf({ edges: [null] }), '/edges/0 must be an object'],
    ['an edge without an id', wf({ edges: [{ source_id: 'a', target_id: 'b' }] }), '/edges/0/id must be a string'],
    [
      'an edge without a source_id',
      wf({ edges: [{ id: 'e', target_id: 'b' }] }),
      '/edges/0/source_id must be a string',
    ],
    [
      'an edge with a numeric target_id',
      wf({ edges: [{ id: 'e', source_id: 'a', target_id: 2 }] }),
      '/edges/0/target_id must be a string',
    ],
    [
      'an edge with a boolean condition',
      wf({ edges: [{ id: 'e', source_id: 'a', target_id: 'b', condition: true }] }),
      '/edges/0/condition must be a string or null',
    ],
    ['a numeric name', wf({ name: 7 }), '/name must be a string or null'],
  ])('refuses a workflow with %s, naming the JSON pointer', (_name, text, expected) => {
    expect(message('workflow', text)).toContain(`b/f.json: ${expected}`)
  })

  it.each([
    ['type', 1],
    ['workflow_id', ['x']],
    ['render_config_id', {}],
  ])('refuses a task template whose %s is not a string', (key, value) => {
    expect(message('task_template', JSON.stringify({ id: 't', [key]: value }))).toContain(
      `/${key} must be a string or null`,
    )
  })

  it.each([
    ['task_type', 1],
    ['output_namespace', false],
    ['task_type', {}],
  ])('refuses a subtask template whose %s is not a string or null', (key, value) => {
    expect(message('subtask_template', JSON.stringify({ id: 's', [key]: value }))).toContain(
      `/${key} must be a string or null`,
    )
  })

  it('names the pointer of the first problem, nodes before edges', () => {
    expect(message('workflow', wf({ nodes: [{ id: 'a', type: 1 }], edges: [null] }))).toContain('/nodes/0/type')
  })

  it('keeps members the model does not declare, of any type', () => {
    const text = wf({
      nodes: [{ id: 'a', type: 'TASK', extra: null, input_mapping: { a: 'b' }, split_task: 5 }],
      edges: [{ id: 'e', source_id: 'a', target_id: 'a', weight: [1] }],
      version: 'x',
    })
    expect(parseArtifact('workflow', 'b/f.json', text)).toMatchObject({ model: { kind: 'workflow' } })
    expect(parseArtifact('task_template', 'b/f.json', '{"id": "t", "claimable": "yes"}')).toMatchObject({
      model: { kind: 'task_template' },
    })
    expect(parseArtifact('subtask_template', 'b/f.json', '{"id": "s", "plugin_properties": {"a": [1]}}')).toMatchObject(
      { model: { kind: 'subtask_template' } },
    )
  })

  it('accepts a template with only an id', () => {
    expect(parseArtifact('task_template', 'b/f.json', '{"id": "t"}')).toMatchObject({
      model: { kind: 'task_template' },
    })
  })
})

describe('loadErrorFromParse', () => {
  it('puts the path and position in the message and keeps what the parser reported', () => {
    expect(loadErrorFromParse('a/b.json', { code: 'duplicate_key', message: 'dup', line: 4, column: 2 })).toEqual({
      code: 'duplicate_key',
      parser: 'dup',
      message: 'a/b.json: dup (line 4, column 2)',
      line: 4,
      column: 2,
    })
  })
})

describe('checkBeforeSave', () => {
  it('is null for acceptable text', () => {
    expect(checkBeforeSave('workflow', 'b/w.json', WORKFLOW)).toBeNull()
    expect(checkBeforeSave('html_template', 'b/p.gohtml', 'anything')).toBeNull()
  })

  it('returns the load error for text that would not load', () => {
    expect(checkBeforeSave('workflow', 'b/w.json', '{"id": "w"}')).toMatchObject({ code: 'invalid_artifact' })
    expect(checkBeforeSave('workflow', 'b/w.json', '{')).toMatchObject({ code: 'invalid_json' })
  })
})

describe('parseArtifact null and free-form members', () => {
  it('loads a workflow whose optional string members are null, as TNSW does', () => {
    const text = wf({
      name: null,
      nodes: [{ id: 'a', type: 'TASK', task_template_id: null }],
      edges: [{ id: 'e', source_id: 'a', target_id: 'a', condition: null }],
    })
    expect(parseArtifact('workflow', 'b/w.json', text)).toMatchObject({
      model: {
        kind: 'workflow',
        value: { name: null, nodes: [{ task_template_id: null }], edges: [{ condition: null }] },
      },
    })
  })

  it('loads a task template whose type, workflow_id and render_config_id are null', () => {
    const text = '{"id": "t", "type": null, "workflow_id": null, "render_config_id": null}'
    expect(parseArtifact('task_template', 'b/t.json', text)).toMatchObject({ model: { kind: 'task_template' } })
  })

  it('loads a subtask template whose task_type and output_namespace are null', () => {
    const text = '{"id": "s", "task_type": null, "output_namespace": null}'
    expect(parseArtifact('subtask_template', 'b/s.json', text)).toMatchObject({ model: { kind: 'subtask_template' } })
  })

  it.each([
    ['null', null],
    ['an array', []],
    ['a string', 'x'],
    ['a number', 3],
    ['an object', { a: 1 }],
  ])('loads a subtask template whose plugin_properties is %s, as json.RawMessage allows', (_name, value) => {
    const text = JSON.stringify({ id: 's', plugin_properties: value })
    expect(parseArtifact('subtask_template', 'b/s.json', text)).toMatchObject({
      model: { kind: 'subtask_template', value: { plugin_properties: value } },
    })
  })

  it('still refuses a node or edge without the members it needs to run', () => {
    expect(message('workflow', wf({ nodes: [{ id: 'a', type: null }] }))).toContain('/nodes/0/type must be a string')
    expect(message('workflow', wf({ edges: [{ id: 'e', source_id: null, target_id: 'a' }] }))).toContain(
      '/edges/0/source_id must be a string',
    )
  })
})

describe('core parse refusals as problems', () => {
  const problems = (kind: string, value: unknown) => checkModelValue(kind, value as never).map((p) => p.pointer)

  it('lists an empty, null or non-string role at its index, and a bad claimable, read or roles', () => {
    expect(problems('task_template', { id: 't', read: { roles: ['a', '', null, 3] } })).toEqual([
      '/read/roles/1',
      '/read/roles/2',
      '/read/roles/3',
    ])
    expect(problems('task_template', { id: 't', claimable: 'yes' })).toEqual(['/claimable'])
    expect(problems('task_template', { id: 't', read: 'x' })).toEqual(['/read'])
    expect(problems('task_template', { id: 't', read: { roles: 'x' } })).toEqual(['/read/roles'])
  })

  it('accepts null and absent members, which core leaves at their zero value', () => {
    expect(problems('task_template', { id: 't', claimable: null, read: null })).toEqual([])
    expect(problems('task_template', { id: 't', read: { roles: null } })).toEqual([])
    expect(problems('subtask_template', { id: 's', draft: null, extensions: null })).toEqual([])
  })

  it('requires draft.command and output_namespace when a draft is set', () => {
    expect(problems('subtask_template', { id: 's', draft: {} })).toEqual(['/draft/command', '/output_namespace'])
    expect(problems('subtask_template', { id: 's', draft: { command: 'x' }, output_namespace: 'n' })).toEqual([])
    expect(problems('subtask_template', { id: 's', draft: 5 })).toEqual(['/draft'])
  })

  it('requires each extension to be an object with a string id and phase', () => {
    expect(
      problems('subtask_template', { id: 's', extensions: [{ id: 'a', phase: 'PRE_RESUME' }, 4, { id: 'b' }] }),
    ).toEqual(['/extensions/1', '/extensions/2/phase'])
    expect(problems('subtask_template', { id: 's', extensions: {} })).toEqual(['/extensions'])
  })

  it('has none for other kinds, or a value that is not an object', () => {
    expect(problems('workflow', { read: { roles: [''] } })).toEqual([])
    expect(problems('task_template', [])).toEqual([])
  })

  it('parseArtifact returns them with the model', () => {
    const r = parseArtifact('task_template', 'b/t.json', '{"id": "t", "read": {"roles": [""]}}')
    expect(r).toMatchObject({ model: { kind: 'task_template' }, problems: [{ pointer: '/read/roles/0' }] })
  })
})
