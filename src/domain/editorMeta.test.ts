// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  editorMetaPath,
  loadEditorMeta,
  loadLevelPins,
  parseEditorMeta,
  prepareEditorMetaSave,
  saveEditorMeta,
  serializeEditorMeta,
  type WorkflowEditorMeta,
} from '@/domain/editorMeta'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import { findArtifact, openWorkspace } from '@/domain/workspace'

const meta = (
  entries: [string, { x: number; y: number; extra?: Record<string, never> }][],
  rest: Partial<WorkflowEditorMeta> = {},
): WorkflowEditorMeta => ({
  nodes: new Map(entries),
  ...rest,
})

describe('editorMetaPath', () => {
  it('is the layout path of a workflow file, or null', () => {
    expect(editorMetaPath('b/flow/workflow.json')).toBe('b/flow/.layout/workflow.layout')
    expect(editorMetaPath('b/flow/page.gohtml')).toBeNull()
  })
})

describe('serializeEditorMeta', () => {
  it('writes schema, nodes sorted by id, rounded whole numbers, 2-space indentation and a trailing newline', () => {
    const text = serializeEditorMeta(
      meta([
        ['b', { x: 1.5, y: 2.4 }],
        ['a', { x: -0.2, y: 3 }],
      ]),
      ['a', 'b'],
    )
    expect(text).toBe(
      JSON.stringify(
        {
          schema: 'workflow-studio/layout@1',
          nodes: [
            { id: 'a', x: 0, y: 3 },
            { id: 'b', x: 2, y: 2 },
          ],
        },
        null,
        2,
      ) + '\n',
    )
  })

  it('writes -0 as 0', () => {
    expect(serializeEditorMeta(meta([['a', { x: -0, y: -0.4 }]]), ['a'])).not.toContain('-0')
  })

  it('writes an empty node list as []', () => {
    expect(serializeEditorMeta(meta([]), [])).toBe('{\n  "schema": "workflow-studio/layout@1",\n  "nodes": []\n}\n')
  })

  it('writes level only when pinned, between schema and nodes', () => {
    const text = serializeEditorMeta(meta([], { level: 'macro' }), [])
    expect(text).toBe('{\n  "schema": "workflow-studio/layout@1",\n  "level": "macro",\n  "nodes": []\n}\n')
  })

  it('drops nodes whose ids are not in nodeIds', () => {
    const text = serializeEditorMeta(
      meta([
        ['a', { x: 1, y: 1 }],
        ['gone', { x: 2, y: 2 }],
      ]),
      ['a'],
    )
    expect(text).toContain('"a"')
    expect(text).not.toContain('gone')
  })

  it('sorts by UTF-16 code units, including integer-like and __proto__ ids', () => {
    const text = serializeEditorMeta(
      meta([
        ['b', { x: 0, y: 0 }],
        ['10', { x: 0, y: 0 }],
        ['__proto__', { x: 0, y: 0 }],
        ['2', { x: 0, y: 0 }],
        ['B', { x: 0, y: 0 }],
      ]),
      ['b', '10', '__proto__', '2', 'B'],
    )
    const ids = [...text.matchAll(/"id": "([^"]*)"/g)].map((m) => m[1])
    expect(ids).toEqual(['10', '2', 'B', '__proto__', 'b'])
  })

  it('writes unknown members sorted: top-level ones after nodes, entry ones after id, x and y', () => {
    const text = serializeEditorMeta(
      {
        nodes: new Map([['a', { x: 1, y: 2, extra: { zz: [1], '5': 'five', aa: { k: true } } }]]),
        extra: { zeta: 1, alpha: { n: [1, 2] } },
      },
      ['a'],
    )
    expect(text).toBe(`{
  "schema": "workflow-studio/layout@1",
  "nodes": [
    {
      "id": "a",
      "x": 1,
      "y": 2,
      "5": "five",
      "aa": {
        "k": true
      },
      "zz": [
        1
      ]
    }
  ],
  "alpha": {
    "n": [
      1,
      2
    ]
  },
  "zeta": 1
}
`)
  })

  it('refuses to replace a layout file that is not a layout, and replaces it with overwriteInvalid', async () => {
    const { store, workflow } = await setup({ ...BASE, [LAYOUT]: 'garbage' })
    const loaded = await loadEditorMeta(store, workflow)
    const m = meta([['a', { x: 1, y: 1 }]])
    await expect(saveEditorMeta(store, workflow, m, loaded.source)).rejects.toMatchObject({ code: 'invalid_layout' })
    expect(store.files()[LAYOUT]).toBe('garbage')
    const done = await saveEditorMeta(store, workflow, m, loaded.source, { overwriteInvalid: true })
    expect(done.written).toBe(true)
    expect(store.files()[LAYOUT]).toBe(serializeEditorMeta(m, ['a', 'b']))
  })

  it('refuses a workflow that did not load, such as one with a null node', async () => {
    const files = {
      ...BASE,
      'b/flow/workflow.json': JSON.stringify({ id: 'flow', nodes: [null, { id: 'a', type: 'TASK' }], edges: [] }),
    }
    const { store, workflow } = await setup(files)
    expect(workflow.loadError).toMatchObject({ code: 'invalid_artifact' })
    await expect(saveEditorMeta(store, workflow, meta([['a', { x: 1, y: 1 }]]), null)).rejects.toMatchObject({
      code: 'artifact_has_load_error',
    })
  })

  it('keeps unknown members of the previous file when they are in the meta', async () => {
    const text = JSON.stringify({
      schema: 'workflow-studio/layout@1',
      nodes: [{ id: 'a', x: 1, y: 1, color: 'red' }],
      zoom: 2,
    })
    const { store, workflow } = await setup({ ...BASE, [LAYOUT]: text })
    const loaded = await loadEditorMeta(store, workflow)
    loaded.meta.nodes.set('b', { x: 5, y: 5 })
    await saveEditorMeta(store, workflow, loaded.meta, loaded.source)
    expect(JSON.parse(store.files()[LAYOUT])).toEqual({
      schema: 'workflow-studio/layout@1',
      nodes: [
        { id: 'a', x: 1, y: 1, color: 'red' },
        { id: 'b', x: 5, y: 5 },
      ],
      zoom: 2,
    })
  })

  it('refuses a coordinate that is not finite', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(() => serializeEditorMeta(meta([['a', { x: bad, y: 0 }]]), ['a'])).toThrow(
        expect.objectContaining({ code: 'invalid_value' }),
      )
      expect(() => serializeEditorMeta(meta([['a', { x: 0, y: bad }]]), ['a'])).toThrow(StudioError)
    }
  })
})

describe('parseEditorMeta', () => {
  it('reads what serializeEditorMeta writes', () => {
    const original: WorkflowEditorMeta = {
      level: 'task',
      nodes: new Map([
        ['a', { x: 1, y: 2, extra: { note: 'n' } }],
        ['b', { x: 3, y: 4 }],
      ]),
      extra: { future: [1] },
    }
    expect(parseEditorMeta(serializeEditorMeta(original, ['a', 'b']))).toEqual(original)
  })

  it('returns null for text that is not a layout file', () => {
    expect(parseEditorMeta('{')).toBeNull()
    expect(parseEditorMeta('[]')).toBeNull()
    expect(parseEditorMeta('{"nodes": []}')).toBeNull()
    expect(parseEditorMeta('{"schema": "other@2", "nodes": []}')).toBeNull()
  })

  it('keeps the first of a duplicate id and skips entries without a usable id or coordinates', () => {
    const parsed = parseEditorMeta(
      JSON.stringify({
        schema: 'workflow-studio/layout@1',
        nodes: [
          { id: 'a', x: 1, y: 1 },
          { id: 'a', x: 9, y: 9 },
          { id: 5, x: 1, y: 1 },
          { id: 'c', x: '1', y: 1 },
          7,
          { id: 'd', x: 2, y: 2 },
        ],
      }),
    )
    expect([...(parsed?.nodes ?? [])]).toEqual([
      ['a', { x: 1, y: 1 }],
      ['d', { x: 2, y: 2 }],
    ])
  })

  it('keeps a level that is not macro or task as an unknown member and tolerates a missing nodes list', () => {
    const parsed = parseEditorMeta('{"schema": "workflow-studio/layout@1", "level": "other"}')
    expect(parsed).toEqual({ nodes: new Map(), extra: { level: 'other' } })
  })

  it('keeps node entries it cannot place, in file order', () => {
    const parsed = parseEditorMeta(
      JSON.stringify({
        schema: 'workflow-studio/layout@1',
        nodes: [{ id: 'c', x: '1', y: 1 }, { id: 'a', x: 1, y: 1 }, 7, { id: 'a', x: 9, y: 9 }],
      }),
    )
    expect(parsed?.unmodelledNodes).toEqual([{ id: 'c', x: '1', y: 1 }, 7, { id: 'a', x: 9, y: 9 }])
  })

  it('is null when nodes is present but not an array', () => {
    expect(parseEditorMeta('{"schema": "workflow-studio/layout@1", "nodes": {}}')).toBeNull()
  })

  it('round-trips unknown members, an unknown level and unmodelled entries through a save', () => {
    const text = JSON.stringify({
      schema: 'workflow-studio/layout@1',
      level: 'future',
      nodes: [{ id: 'a', x: 1, y: 2, color: 'red' }, { id: 'b', x: 'far', y: 1 }, null],
      zoom: { k: 2 },
    })
    const parsed = parseEditorMeta(text)
    if (!parsed) throw new Error('layout expected')
    const out = JSON.parse(serializeEditorMeta(parsed, ['a'])) as unknown
    expect(out).toEqual(JSON.parse(text))
  })

  it('does not write an unknown level twice once a level is pinned', () => {
    const parsed = parseEditorMeta('{"schema": "workflow-studio/layout@1", "level": "future"}')
    if (!parsed) throw new Error('layout expected')
    const text = serializeEditorMeta({ ...parsed, level: 'macro' }, [])
    expect(JSON.parse(text)).toMatchObject({ level: 'macro' })
    expect(text.match(/"level"/g)).toHaveLength(1)
  })

  it('keeps an __proto__ id as a map key', () => {
    const parsed = parseEditorMeta(
      '{"schema": "workflow-studio/layout@1", "nodes": [{"id": "__proto__", "x": 1, "y": 2}]}',
    )
    expect(parsed?.nodes.get('__proto__')).toEqual({ x: 1, y: 2 })
  })
})

const MANIFEST = JSON.stringify({
  artifacts: [
    { id: 'flow', kind: 'workflow', path: 'flow/workflow.json' },
    { id: 'page', kind: 'html_template', path: 'flow/page.gohtml' },
  ],
})
const WORKFLOW = JSON.stringify({
  id: 'flow',
  nodes: [
    { id: 'a', type: 'START' },
    { id: 'b', type: 'END' },
  ],
  edges: [],
})
const BASE = { 'b/manifest.json': MANIFEST, 'b/flow/workflow.json': WORKFLOW, 'b/flow/page.gohtml': '<p/>' }
const LAYOUT = 'b/flow/.layout/workflow.layout'

async function setup(files: Record<string, string> = BASE) {
  const store = createMemoryStore(files)
  const ws = await openWorkspace(store)
  const workflow = findArtifact(ws, { bundle: 'b', kind: 'workflow', id: 'flow' })
  if (!workflow) throw new Error('workflow expected')
  return { store, ws, workflow }
}

describe('loadEditorMeta', () => {
  it('is empty with no source when there is no layout file', async () => {
    const { store, workflow } = await setup()
    expect(await loadEditorMeta(store, workflow)).toEqual({
      meta: { nodes: new Map() },
      source: null,
      error: null,
      warnings: [],
    })
  })

  it('reads the layout file and returns its text and etag', async () => {
    const text = serializeEditorMeta(meta([['a', { x: 5, y: 6 }]]), ['a'])
    const { store, workflow } = await setup({ ...BASE, [LAYOUT]: text })
    const loaded = await loadEditorMeta(store, workflow)
    expect(loaded.meta.nodes.get('a')).toEqual({ x: 5, y: 6 })
    expect(loaded.source?.text).toBe(text)
  })

  it('reports a file that does not parse as an error with an empty layout, keeping its text and etag', async () => {
    const { store, workflow } = await setup({ ...BASE, [LAYOUT]: 'garbage' })
    const loaded = await loadEditorMeta(store, workflow)
    expect(loaded.meta.nodes.size).toBe(0)
    expect(loaded.source?.text).toBe('garbage')
    expect(loaded.error).toMatchObject({ code: 'invalid_json' })
    expect(loaded.error?.message).toContain(LAYOUT)
  })

  it('reports a layout with another schema as invalid_layout', async () => {
    const { store, workflow } = await setup({ ...BASE, [LAYOUT]: '{"schema": "other@2"}' })
    expect((await loadEditorMeta(store, workflow)).error).toMatchObject({ code: 'invalid_layout' })
  })

  it('throws other read errors', async () => {
    const store = createMemoryStore(BASE, { readErrors: { [LAYOUT]: { code: 'permission_denied', message: 'no' } } })
    const ws = await openWorkspace(store)
    const workflow = findArtifact(ws, { bundle: 'b', kind: 'workflow', id: 'flow' })
    if (!workflow) throw new Error('workflow expected')
    await expect(loadEditorMeta(store, workflow)).rejects.toMatchObject({ code: 'permission_denied' })
  })

  it('is empty for an artifact that has no layout path', async () => {
    const { store, ws } = await setup()
    const page = findArtifact(ws, { bundle: 'b', kind: 'html_template', id: 'page' })
    if (!page) throw new Error('page expected')
    expect(await loadEditorMeta(store, page)).toEqual({
      meta: { nodes: new Map() },
      source: null,
      error: null,
      warnings: [],
    })
  })
})

describe('saveEditorMeta', () => {
  it('writes the layout file once and writes nothing for the same text again', async () => {
    const { store, workflow } = await setup()
    const m = meta([
      ['a', { x: 1.2, y: 2 }],
      ['unknown-node', { x: 0, y: 0 }],
    ])
    const first = await saveEditorMeta(store, workflow, m, null)
    expect(first.written).toBe(true)
    expect(store.files()[LAYOUT]).toBe(serializeEditorMeta(m, ['a', 'b']))
    expect(store.files()[LAYOUT]).not.toContain('unknown-node')
    const again = await saveEditorMeta(store, workflow, m, first.source)
    expect(again).toEqual({ source: first.source, written: false })
    expect(store.changes()).toHaveLength(1)
  })

  it('updates with the previous etag and reports a conflict when the file changed outside', async () => {
    const { store, workflow } = await setup()
    const first = await saveEditorMeta(store, workflow, meta([['a', { x: 1, y: 1 }]]), null)
    const second = await saveEditorMeta(store, workflow, meta([['a', { x: 2, y: 2 }]]), first.source)
    expect(second.written).toBe(true)
    store.setFile(LAYOUT, 'changed')
    await expect(saveEditorMeta(store, workflow, meta([['a', { x: 3, y: 3 }]]), second.source)).rejects.toMatchObject({
      code: 'conflict',
    })
  })

  it('refuses a workflow that did not load, and an artifact with no layout path', async () => {
    const { store, ws } = await setup({ ...BASE, 'b/flow/workflow.json': '{' })
    const broken = findArtifact(ws, { bundle: 'b', kind: 'workflow', id: 'flow' })
    if (!broken) throw new Error('workflow expected')
    await expect(saveEditorMeta(store, broken, meta([]), null)).rejects.toMatchObject({
      code: 'artifact_has_load_error',
    })
    const page = findArtifact(ws, { bundle: 'b', kind: 'html_template', id: 'page' })
    if (!page) throw new Error('page expected')
    await expect(saveEditorMeta(store, page, meta([]), null)).rejects.toMatchObject({ code: 'invalid_path' })
  })

  it('refuses to replace a layout file that is not a layout, and replaces it with overwriteInvalid', async () => {
    const { store, workflow } = await setup({ ...BASE, [LAYOUT]: 'garbage' })
    const loaded = await loadEditorMeta(store, workflow)
    const m = meta([['a', { x: 1, y: 1 }]])
    await expect(saveEditorMeta(store, workflow, m, loaded.source)).rejects.toMatchObject({ code: 'invalid_layout' })
    expect(store.files()[LAYOUT]).toBe('garbage')
    const done = await saveEditorMeta(store, workflow, m, loaded.source, { overwriteInvalid: true })
    expect(done.written).toBe(true)
    expect(store.files()[LAYOUT]).toBe(serializeEditorMeta(m, ['a', 'b']))
  })

  it('keeps unknown members of the previous file when they are in the meta', async () => {
    const text = JSON.stringify({
      schema: 'workflow-studio/layout@1',
      nodes: [{ id: 'a', x: 1, y: 1, color: 'red' }],
      zoom: 2,
    })
    const { store, workflow } = await setup({ ...BASE, [LAYOUT]: text })
    const loaded = await loadEditorMeta(store, workflow)
    loaded.meta.nodes.set('b', { x: 5, y: 5 })
    await saveEditorMeta(store, workflow, loaded.meta, loaded.source)
    expect(JSON.parse(store.files()[LAYOUT])).toEqual({
      schema: 'workflow-studio/layout@1',
      nodes: [
        { id: 'a', x: 1, y: 1, color: 'red' },
        { id: 'b', x: 5, y: 5 },
      ],
      zoom: 2,
    })
  })

  it('refuses a coordinate that is not finite and writes nothing', async () => {
    const { store, workflow } = await setup()
    await expect(saveEditorMeta(store, workflow, meta([['a', { x: NaN, y: 0 }]]), null)).rejects.toMatchObject({
      code: 'invalid_value',
    })
    expect(store.changes()).toHaveLength(0)
  })
})

describe('loadLevelPins', () => {
  it('returns the pinned level of each workflow whose layout pins one, by workflow path', async () => {
    const pinned = serializeEditorMeta(meta([], { level: 'macro' }), [])
    const { store, ws } = await setup({ ...BASE, [LAYOUT]: pinned })
    expect(await loadLevelPins(store, ws)).toEqual({
      pins: new Map([['b/flow/workflow.json', 'macro']]),
      errors: new Map(),
    })
  })

  it('skips workflows with no layout file or no pin', async () => {
    const unpinned = serializeEditorMeta(meta([]), [])
    const a = await setup({ ...BASE, [LAYOUT]: unpinned })
    expect((await loadLevelPins(a.store, a.ws)).pins.size).toBe(0)
    const b = await setup()
    expect((await loadLevelPins(b.store, b.ws)).pins.size).toBe(0)
  })

  it('reports a layout file that reads but does not parse, with its path in the message', async () => {
    const { store, ws } = await setup({ ...BASE, [LAYOUT]: 'junk' })
    const result = await loadLevelPins(store, ws)
    expect(result.pins.size).toBe(0)
    expect([...result.errors.keys()]).toEqual(['b/flow/workflow.json'])
    expect(result.errors.get('b/flow/workflow.json')).toMatchObject({ code: 'invalid_json' })
    expect(result.errors.get('b/flow/workflow.json')?.message).toContain(LAYOUT)
  })

  it('reports a JSON value that is not a layout as invalid_layout', async () => {
    const { store, ws } = await setup({ ...BASE, [LAYOUT]: '[]' })
    expect((await loadLevelPins(store, ws)).errors.get('b/flow/workflow.json')).toMatchObject({
      code: 'invalid_layout',
    })
  })

  it('is empty for a workspace with no workflow', async () => {
    const empty = createMemoryStore({})
    expect(await loadLevelPins(empty, await openWorkspace(empty))).toEqual({ pins: new Map(), errors: new Map() })
  })

  it('reports an unreadable layout file per workflow and still returns the other pins', async () => {
    const manifest = JSON.stringify({
      artifacts: [
        { id: 'flow', kind: 'workflow', path: 'flow/workflow.json' },
        { id: 'two', kind: 'workflow', path: 'two/workflow.json' },
      ],
    })
    const pinned = serializeEditorMeta(meta([], { level: 'task' }), [])
    const store = createMemoryStore(
      {
        'b/manifest.json': manifest,
        'b/flow/workflow.json': WORKFLOW,
        'b/two/workflow.json': WORKFLOW.replace('"flow"', '"two"'),
        'b/two/.layout/workflow.layout': pinned,
      },
      { readErrors: { [LAYOUT]: { code: 'permission_denied', message: 'no' } } },
    )
    const result = await loadLevelPins(store, await openWorkspace(store))
    expect(result.pins).toEqual(new Map([['b/two/workflow.json', 'task']]))
    expect(result.errors).toEqual(new Map([['b/flow/workflow.json', { code: 'permission_denied', message: 'no' }]]))
  })
})

describe('prepareEditorMetaSave', () => {
  const ref = { bundle: 'b', kind: 'workflow', id: 'flow', version: '' }

  it('returns the layout write and leaves the workspace as it was', async () => {
    const { ws } = await setup()
    const part = prepareEditorMetaSave(ws, ref, meta([['a', { x: 1, y: 2 }]]), null)
    expect(part.writes).toEqual([{ path: LAYOUT, text: part.text, ifMatch: null }])
    expect(part.workspace).toBe(ws)
    expect(part.workflowPath).toBe('b/flow/workflow.json')
    expect(part.summary).toBe('Update layout of workflow flow')
  })

  it('keeps the summary on one line when the workflow id holds a line break', async () => {
    const files = { ...BASE, 'b/manifest.json': MANIFEST.replace('"flow"', '"a\\nb"') }
    const ws = await openWorkspace(createMemoryStore(files))
    const part = prepareEditorMetaSave(ws, { ...ref, id: 'a\nb' }, meta([]), null)
    expect(part.summary).toBe('Update layout of workflow a b')
  })

  it('has no write when the text equals the previous source', async () => {
    const { ws } = await setup()
    const text = serializeEditorMeta(meta([['a', { x: 1, y: 2 }]]), ['a', 'b'])
    const part = prepareEditorMetaSave(ws, ref, meta([['a', { x: 1, y: 2 }]]), { text, etag: '"e"' })
    expect(part.writes).toEqual([])
  })

  it('refuses an unknown workflow and a previous that is not a layout', async () => {
    const { ws } = await setup()
    expect(() => prepareEditorMetaSave(ws, { ...ref, id: 'nope' }, meta([]), null)).toThrow(/no workflow "nope"/)
    expect(() => prepareEditorMetaSave(ws, ref, meta([]), { text: '[]', etag: '"e"' })).toThrow(/isn't a layout/)
    expect(
      prepareEditorMetaSave(ws, ref, meta([]), { text: '[]', etag: '"e"' }, { overwriteInvalid: true }).writes,
    ).toHaveLength(1)
  })
})
