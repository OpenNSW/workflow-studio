// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { detectGenericShape, loadErrorFromParse, parseArtifact } from '@/domain/artifacts/parse'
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
    })
  })

  it('keeps an unknown kind as JSON when its file is .json and as text otherwise', () => {
    expect(parseArtifact('future_kind', 'b/f.json', '{"a": 1}')).toEqual({
      model: { kind: 'opaque_json', value: { a: 1 } },
    })
    expect(parseArtifact('future_kind', 'b/f.md', '# hi')).toEqual({ model: { kind: 'opaque_text', text: '# hi' } })
    expect(parseArtifact('future_kind', 'b/f.json', '{')).toMatchObject({ error: { code: 'invalid_json' } })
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
      '/nodes/1/task_template_id must be a string',
    ],
    [
      'a null task_template_id',
      wf({ nodes: [{ id: 'a', type: 'TASK', task_template_id: null }] }),
      '/nodes/0/task_template_id must be a string',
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
      '/edges/0/condition must be a string',
    ],
    ['a numeric name', wf({ name: 7 }), '/name must be a string'],
  ])('refuses a workflow with %s, naming the JSON pointer', (_name, text, expected) => {
    expect(message('workflow', text)).toContain(`b/f.json: ${expected}`)
  })

  it.each([
    ['type', 1],
    ['workflow_id', ['x']],
    ['render_config_id', {}],
  ])('refuses a task template whose %s is not a string', (key, value) => {
    expect(message('task_template', JSON.stringify({ id: 't', [key]: value }))).toContain(`/${key} must be a string`)
  })

  it.each([
    ['task_type', 1, 'must be a string'],
    ['output_namespace', false, 'must be a string'],
    ['plugin_properties', [], 'must be an object'],
    ['plugin_properties', 'x', 'must be an object'],
    ['plugin_properties', null, 'must be an object'],
  ])('refuses a subtask template whose %s is wrong', (key, value, what) => {
    expect(message('subtask_template', JSON.stringify({ id: 's', [key]: value }))).toContain(`/${key} ${what}`)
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
  it('puts the path and position in the message', () => {
    expect(loadErrorFromParse('a/b.json', { code: 'duplicate_key', message: 'dup', line: 4, column: 2 })).toEqual({
      code: 'duplicate_key',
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
