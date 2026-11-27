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
