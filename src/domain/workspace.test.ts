// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { DEFAULT_FORMAT_OPTIONS } from '@/domain/json/format'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import {
  createArtifact,
  findArtifact,
  initWorkspace,
  openWorkspace,
  prepareArtifactSave,
  prepareCreateArtifacts,
  saveArtifact,
} from '@/domain/workspace'

const MANIFEST = `{
  "artifacts": [
    {
      "id": "flow",
      "kind": "workflow",
      "version": "",
      "path": "flow/workflow.json"
    },
    {
      "id": "page",
      "kind": "html_template",
      "version": "",
      "path": "flow/page.gohtml"
    }
  ]
}
`
const WORKFLOW = '{\n  "id": "flow",\n  "name": "Flow",\n  "nodes": [],\n  "edges": []\n}\n'
const BASE = {
  'b/manifest.json': MANIFEST,
  'b/flow/workflow.json': WORKFLOW,
  'b/flow/page.gohtml': '<p>hi</p>\n',
}

async function failure(promise: Promise<unknown>): Promise<StudioError> {
  try {
    await promise
  } catch (e) {
    if (e instanceof StudioError) return e
    throw e
  }
  throw new Error('expected a StudioError')
}

function manifestWith(rows: unknown[]): string {
  return JSON.stringify({ artifacts: rows })
}

describe('openWorkspace', () => {
  it('loads every bundle with its artifacts', async () => {
    const ws = await openWorkspace(createMemoryStore(BASE))
    expect(ws.bundles.map((b) => b.name)).toEqual(['b'])
    const [bundle] = ws.bundles
    expect(bundle.manifestPath).toBe('b/manifest.json')
    expect(bundle.manifestError).toBeNull()
    expect(bundle.artifacts.map((a) => [a.ref.kind, a.ref.id, a.path, a.rowPath])).toEqual([
      ['workflow', 'flow', 'b/flow/workflow.json', 'flow/workflow.json'],
      ['html_template', 'page', 'b/flow/page.gohtml', 'flow/page.gohtml'],
    ])
    expect(bundle.artifacts[0].model).toMatchObject({ kind: 'workflow' })
    expect(bundle.artifacts[0].source?.text).toBe(WORKFLOW)
    expect(bundle.artifacts[1].model).toEqual({ kind: 'html_template', text: '<p>hi</p>\n' })
  })

  it('opens an empty store as no bundles and the default format', async () => {
    const ws = await openWorkspace(createMemoryStore({}))
    expect(ws.bundles).toEqual([])
    expect(ws.format).toEqual({ options: DEFAULT_FORMAT_OPTIONS, from: 'default', error: null })
  })

  it('reads the format from .prettierrc', async () => {
    const ws = await openWorkspace(createMemoryStore({ ...BASE, '.prettierrc': '{"printWidth": 60}' }))
    expect(ws.format).toMatchObject({ from: '.prettierrc', error: null, options: { printWidth: 60 } })
  })

  it('reports an unusable .prettierrc as a format error without blocking the load', async () => {
    const ws = await openWorkspace(createMemoryStore({ ...BASE, '.prettierrc': 'tabWidth: 4' }))
    expect(ws.format.error?.code).toBe('format_config_invalid')
    expect(ws.bundles[0].artifacts.every((a) => a.loadError === null)).toBe(true)
  })

  it('reports a .prettierrc that cannot be read as a format error', async () => {
    const store = createMemoryStore(BASE, {
      readErrors: { '.prettierrc': { code: 'not_a_file', message: 'is a symlink' } },
    })
    const ws = await openWorkspace(store)
    expect(ws.format.error).toMatchObject({ code: 'format_config_invalid' })
    expect(ws.format.error?.message).toContain('is a symlink')
  })

  it('shows a broken manifest on the bundle and loads the others', async () => {
    const ws = await openWorkspace(
      createMemoryStore({ ...BASE, 'c/manifest.json': '{"artifacts": [', 'd/manifest.json': '{}' }),
    )
    const byName = Object.fromEntries(ws.bundles.map((b) => [b.name, b]))
    expect(byName.b.manifestError).toBeNull()
    expect(byName.c.manifestError).toMatchObject({ code: 'invalid_json' })
    expect(byName.c.manifestError?.message).toContain('c/manifest.json')
    expect(byName.c.manifestSource).toBeNull()
    expect(byName.c.artifacts).toEqual([])
    expect(byName.d.manifestError).toMatchObject({ code: 'invalid_artifact' })
  })

  it('shows an unreadable manifest as a bundle error', async () => {
    const store = createMemoryStore(BASE, {
      readErrors: { 'b/manifest.json': { code: 'too_large', message: 'too big' } },
    })
    const ws = await openWorkspace(store)
    expect(ws.bundles[0].manifestError).toEqual({ code: 'too_large', message: 'too big' })
  })

  it('turns an invalid or duplicate row into an artifact with a load error', async () => {
    const files = {
      'b/manifest.json': manifestWith([
        { id: 'flow', kind: 'workflow', path: 'flow/workflow.json' },
        { id: 'flow', kind: 'workflow', path: 'flow/workflow.json' },
        { id: 'broken', kind: 'workflow' },
      ]),
      'b/flow/workflow.json': WORKFLOW,
    }
    const { artifacts } = (await openWorkspace(createMemoryStore(files))).bundles[0]
    expect(artifacts.map((a) => a.loadError?.code ?? null)).toEqual([null, 'duplicate_row', 'invalid_row'])
    expect(artifacts[1].model).toBeNull()
    expect(artifacts[2].ref.id).toBe('broken')
    expect(
      findArtifact(await openWorkspace(createMemoryStore(files)), { bundle: 'b', kind: 'workflow', id: 'flow' })
        ?.loadError,
    ).toBeNull()
  })

  it('refuses a row path outside the workspace or with a dot segment or foreign extension, and reads nothing for it', async () => {
    const files = {
      'b/manifest.json': manifestWith([
        { id: 'up', kind: 'workflow', path: '../x/workflow.json' },
        { id: 'abs', kind: 'workflow', path: '/etc/w.json' },
        { id: 'dot', kind: 'workflow', path: '.hidden/w.json' },
        { id: 'py', kind: 'workflow', path: 'boto3/__init__.py' },
      ]),
    }
    const { artifacts } = (await openWorkspace(createMemoryStore(files))).bundles[0]
    expect(artifacts.map((a) => a.loadError?.code)).toEqual([
      'outside_workspace',
      'outside_workspace',
      'path_not_allowed',
      'path_not_allowed',
    ])
    expect(artifacts[0].loadError?.message).toBe('path is outside the workspace: ../x/workflow.json')
  })

  it('shows a missing file as not_found and keeps the other artifacts', async () => {
    const files = { ...BASE }
    delete (files as Record<string, string>)['b/flow/page.gohtml']
    const { artifacts } = (await openWorkspace(createMemoryStore(files))).bundles[0]
    expect(artifacts[1].loadError).toEqual({ code: 'not_found', message: 'file not found: b/flow/page.gohtml' })
    expect(artifacts[0].loadError).toBeNull()
  })

  it('shows a file that fails the kind rules as invalid_artifact and keeps its source text', async () => {
    const files = { ...BASE, 'b/flow/workflow.json': '{"id": "flow"}' }
    const { artifacts } = (await openWorkspace(createMemoryStore(files))).bundles[0]
    expect(artifacts[0].loadError?.code).toBe('invalid_artifact')
    expect(artifacts[0].source?.text).toBe('{"id": "flow"}')
  })

  it('reads a file listed by two rows once', async () => {
    const files = {
      'b/manifest.json': manifestWith([
        { id: 'one', kind: 'generic_template', path: 'g.json' },
        { id: 'two', kind: 'generic_template', path: 'g.json' },
      ]),
      'b/g.json': '{}',
    }
    const { artifacts } = (await openWorkspace(createMemoryStore(files))).bundles[0]
    expect(artifacts.every((a) => a.loadError === null)).toBe(true)
  })
})

describe('findArtifact', () => {
  it('finds by bundle, kind and id, optionally by version', async () => {
    const files = {
      'b/manifest.json': manifestWith([
        { id: 'd', kind: 'static_data', version: '1', path: 'd1.json' },
        { id: 'd', kind: 'static_data', version: '2', path: 'd2.json' },
      ]),
      'b/d1.json': '{"data": 1}',
      'b/d2.json': '{"data": 2}',
    }
    const ws = await openWorkspace(createMemoryStore(files))
    expect(findArtifact(ws, { bundle: 'b', kind: 'static_data', id: 'd' })?.path).toBe('b/d1.json')
    expect(findArtifact(ws, { bundle: 'b', kind: 'static_data', id: 'd', version: '2' })?.path).toBe('b/d2.json')
    expect(findArtifact(ws, { bundle: 'b', kind: 'static_data', id: 'd', version: '3' })).toBeUndefined()
    expect(findArtifact(ws, { bundle: 'zz', kind: 'static_data', id: 'd' })).toBeUndefined()
  })
})

describe('saveArtifact', () => {
  async function setup() {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    const artifact = findArtifact(ws, { bundle: 'b', kind: 'workflow', id: 'flow' })
    if (artifact?.model?.kind !== 'workflow') throw new Error('workflow expected')
    return { store, ws, artifact, value: artifact.model.value }
  }

  it('writes the edit with the source layout, one change, and returns the updated workspace', async () => {
    const { store, ws, artifact, value } = await setup()
    const next = await saveArtifact(store, ws, artifact.ref, { ...value, name: 'Renamed' })
    expect(store.files()['b/flow/workflow.json']).toBe(WORKFLOW.replace('"Flow"', '"Renamed"'))
    expect(store.changes()).toHaveLength(1)
    expect(store.changes()[0]).toMatchObject({ summary: 'Update workflow flow' })
    const saved = findArtifact(next, { bundle: 'b', kind: 'workflow', id: 'flow' })
    expect(saved?.model).toMatchObject({ value: { name: 'Renamed' } })
    expect(saved?.source?.text).toBe(store.files()['b/flow/workflow.json'])
    expect(findArtifact(ws, { bundle: 'b', kind: 'workflow', id: 'flow' })).toBe(artifact)
  })

  it('can save again from the returned workspace without a conflict', async () => {
    const { store, ws, artifact, value } = await setup()
    const next = await saveArtifact(store, ws, artifact.ref, { ...value, name: 'One' })
    await saveArtifact(store, next, artifact.ref, { ...value, name: 'Two' })
    expect(store.files()['b/flow/workflow.json']).toContain('"Two"')
  })

  it('writes nothing when the value is equal, whatever its key order', async () => {
    const { store, ws, artifact, value } = await setup()
    const reordered = { edges: value.edges, nodes: value.nodes, name: value.name, id: value.id }
    expect(await saveArtifact(store, ws, artifact.ref, reordered)).toBe(ws)
    expect(store.changes()).toHaveLength(0)
  })

  it('refuses an unknown artifact', async () => {
    const { store, ws } = await setup()
    const e = await failure(saveArtifact(store, ws, { bundle: 'b', kind: 'workflow', id: 'nope', version: '' }, {}))
    expect(e.code).toBe('unknown_artifact')
  })

  it('refuses an artifact that has a load error', async () => {
    const store = createMemoryStore({ ...BASE, 'b/flow/workflow.json': '{' })
    const ws = await openWorkspace(store)
    const e = await failure(saveArtifact(store, ws, { bundle: 'b', kind: 'workflow', id: 'flow', version: '' }, {}))
    expect(e.code).toBe('artifact_has_load_error')
    expect(e.path).toBe('b/flow/workflow.json')
  })

  it('refuses every save while .prettierrc is unusable', async () => {
    const store = createMemoryStore({ ...BASE, '.prettierrc': 'x' })
    const ws = await openWorkspace(store)
    const e = await failure(
      saveArtifact(
        store,
        ws,
        { bundle: 'b', kind: 'workflow', id: 'flow', version: '' },
        { id: 'flow', nodes: [], edges: [], z: 1 },
      ),
    )
    expect(e.code).toBe('format_config_invalid')
    expect(store.changes()).toHaveLength(0)
  })

  it('refuses a value JSON cannot hold, naming the file and the place', async () => {
    const { store, ws, artifact, value } = await setup()
    const e = await failure(saveArtifact(store, ws, artifact.ref, { ...value, name: NaN }))
    expect(e.code).toBe('invalid_value')
    expect(e.message).toContain('b/flow/workflow.json')
    expect(e.message).toContain('/name')
    expect(store.changes()).toHaveLength(0)
  })

  it('refuses a value the kind rules would reject, before writing', async () => {
    const { store, ws, artifact } = await setup()
    const e = await failure(saveArtifact(store, ws, artifact.ref, { id: 'flow', nodes: [] }))
    expect(e.code).toBe('invalid_artifact')
    expect(store.changes()).toHaveLength(0)
  })

  it('reports a conflict after an outside change', async () => {
    const { store, ws, artifact, value } = await setup()
    store.setFile('b/flow/workflow.json', '{"id": "flow", "nodes": [], "edges": [], "x": 1}')
    const e = await failure(saveArtifact(store, ws, artifact.ref, { ...value, name: 'X' }))
    expect(e.code).toBe('conflict')
  })

  it('writes a text artifact exactly as given, and nothing when it is unchanged', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    const ref = { bundle: 'b', kind: 'html_template', id: 'page', version: '' }
    expect(await saveArtifact(store, ws, ref, '<p>hi</p>\n')).toBe(ws)
    expect(store.changes()).toHaveLength(0)
    const next = await saveArtifact(store, ws, ref, '<b>new  text</b>')
    expect(store.files()['b/flow/page.gohtml']).toBe('<b>new  text</b>')
    expect(findArtifact(next, ref)?.model).toEqual({ kind: 'html_template', text: '<b>new  text</b>' })
  })

  it('refuses a non-string value for a text artifact', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    const e = await failure(
      saveArtifact(store, ws, { bundle: 'b', kind: 'html_template', id: 'page', version: '' }, { a: 1 }),
    )
    expect(e.code).toBe('invalid_value')
  })
})

describe('createArtifact', () => {
  const NEW = {
    bundle: 'b',
    id: 'second',
    kind: 'workflow' as const,
    path: 'second/workflow.json',
    value: { id: 'second', nodes: [], edges: [] },
  }

  it('writes the file and the manifest row in one change and returns the new workspace', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    const next = await createArtifact(store, ws, NEW)
    expect(store.changes()).toHaveLength(1)
    expect(store.changes()[0].writes.map((w) => [w.path, w.ifMatch === null])).toEqual([
      ['b/second/workflow.json', true],
      ['b/manifest.json', false],
    ])
    expect(store.files()['b/second/workflow.json']).toBe('{ "id": "second", "nodes": [], "edges": [] }\n')
    expect(store.files()['b/manifest.json']).toBe(
      MANIFEST.slice(0, -'    }\n  ]\n}\n'.length) +
        '    },\n    {\n      "id": "second",\n      "kind": "workflow",\n      "version": "",\n      "path": "second/workflow.json"\n    }\n  ]\n}\n',
    )
    const created = findArtifact(next, { bundle: 'b', kind: 'workflow', id: 'second' })
    expect(created).toMatchObject({ path: 'b/second/workflow.json', rowPath: 'second/workflow.json', loadError: null })
    const reopened = await openWorkspace(store)
    expect(reopened.bundles[0].artifacts).toHaveLength(3)
    // The returned workspace can save again without a conflict.
    await createArtifact(store, next, {
      ...NEW,
      id: 'third',
      path: 'third/workflow.json',
      value: { id: 'third', nodes: [], edges: [] },
    })
    expect(store.files()['b/manifest.json']).toContain('"third"')
  })

  it('keeps the manifest members it does not know', async () => {
    const store = createMemoryStore({
      ...BASE,
      'b/manifest.json': MANIFEST.replace('{\n  "artifacts"', '{\n  "x_future": true,\n  "artifacts"'),
    })
    const ws = await openWorkspace(store)
    await createArtifact(store, ws, NEW)
    expect(store.files()['b/manifest.json']).toContain('"x_future": true')
  })

  it('creates an html template from text', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    await createArtifact(store, ws, {
      bundle: 'b',
      id: 'p2',
      kind: 'html_template',
      path: 'p2/page.html',
      value: '<i>x</i>',
    })
    expect(store.files()['b/p2/page.html']).toBe('<i>x</i>')
  })

  it('refuses a duplicate (id, kind) at any version, naming the existing path', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    const e = await failure(createArtifact(store, ws, { ...NEW, id: 'flow' }))
    expect(e.code).toBe('duplicate_artifact')
    expect(e.message).toContain('b/flow/workflow.json')
    expect(store.changes()).toHaveLength(0)
  })

  it('allows the same id under another kind', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    await createArtifact(store, ws, {
      ...NEW,
      id: 'flow',
      kind: 'task_template',
      path: 'flow/task_template.json',
      value: { id: 'flow' },
    })
    expect(store.files()['b/flow/task_template.json']).toBeDefined()
  })

  it('refuses a path that is already listed', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    const e = await failure(createArtifact(store, ws, { ...NEW, path: 'flow/workflow.json' }))
    expect(e.code).toBe('exists')
  })

  it('refuses paths with a dot segment, outside the bundle, or of the wrong type', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    for (const path of ['.x/workflow.json', '../c/workflow.json', 'x/workflow.py', 'x/w.gohtml', '/abs/w.json']) {
      expect((await failure(createArtifact(store, ws, { ...NEW, path }))).code, path).toBe('invalid_path')
    }
    const e = await failure(
      createArtifact(store, ws, { bundle: 'b', id: 'p', kind: 'html_template', path: 'x/p.json', value: '' }),
    )
    expect(e.code).toBe('invalid_path')
  })

  it('refuses static data and unknown kinds', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    expect((await failure(createArtifact(store, ws, { ...NEW, kind: 'static_data' }))).code).toBe('unsupported_kind')
    expect((await failure(createArtifact(store, ws, { ...NEW, kind: 'bogus' as 'workflow' }))).code).toBe(
      'unsupported_kind',
    )
  })

  it('refuses an unknown bundle and a bundle whose manifest did not load', async () => {
    const store = createMemoryStore({ ...BASE, 'c/manifest.json': '{' })
    const ws = await openWorkspace(store)
    expect((await failure(createArtifact(store, ws, { ...NEW, bundle: 'zz' }))).code).toBe('not_found')
    expect((await failure(createArtifact(store, ws, { ...NEW, bundle: 'c' }))).code).toBe('artifact_has_load_error')
  })

  it('refuses a value that fails the kind rules or is not JSON, and an unusable .prettierrc', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    expect((await failure(createArtifact(store, ws, { ...NEW, value: { id: 'second' } }))).code).toBe(
      'invalid_artifact',
    )
    expect(
      (await failure(createArtifact(store, ws, { ...NEW, value: { id: 'second', nodes: [], edges: [], n: NaN } })))
        .code,
    ).toBe('invalid_value')
    const bad = createMemoryStore({ ...BASE, '.prettierrc': 'x' })
    expect((await failure(createArtifact(bad, await openWorkspace(bad), NEW))).code).toBe('format_config_invalid')
    expect(store.changes()).toHaveLength(0)
  })

  it('reports a conflict when the manifest changed on disk, and writes neither file', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    store.setFile('b/manifest.json', MANIFEST + '\n')
    expect((await failure(createArtifact(store, ws, NEW))).code).toBe('conflict')
    expect(store.files()['b/second/workflow.json']).toBeUndefined()
  })
})

describe('initWorkspace', () => {
  it('starts a bundle with an empty manifest and returns the reopened workspace', async () => {
    const store = createMemoryStore({})
    const ws = await initWorkspace(store, 'main')
    expect(store.files()).toEqual({ 'main/manifest.json': '{ "artifacts": [] }\n' })
    expect(ws.bundles.map((b) => b.name)).toEqual(['main'])
    expect(ws.bundles[0].manifestError).toBeNull()
  })

  it('refuses a bad bundle name, an existing bundle and an unusable .prettierrc', async () => {
    for (const name of ['Main', '', '-x', 'a/b', '.hidden']) {
      expect((await failure(initWorkspace(createMemoryStore({}), name))).code, name).toBe('invalid_bundle_name')
    }
    expect((await failure(initWorkspace(createMemoryStore(BASE), 'b'))).code).toBe('exists')
    expect((await failure(initWorkspace(createMemoryStore({ '.prettierrc': 'x' }), 'main'))).code).toBe(
      'format_config_invalid',
    )
  })
})

describe('saveArtifact against the on-disk value', () => {
  async function setup() {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    const artifact = findArtifact(ws, { bundle: 'b', kind: 'workflow', id: 'flow' })
    if (artifact?.model?.kind !== 'workflow') throw new Error('workflow expected')
    return { store, ws, artifact, value: artifact.model.value }
  }

  it('writes an edit made in place on the loaded model and passed back', async () => {
    const { store, ws, artifact, value } = await setup()
    value.name = 'Edited in place'
    const next = await saveArtifact(store, ws, artifact.ref, value)
    expect(store.changes()).toHaveLength(1)
    expect(store.files()['b/flow/workflow.json']).toContain('"Edited in place"')
    expect(next).not.toBe(ws)
  })

  it('does not alias the saved model to the caller object', async () => {
    const { store, ws, artifact } = await setup()
    const mine = { id: 'flow', name: 'One', nodes: [], edges: [] }
    const next = await saveArtifact(store, ws, artifact.ref, mine)
    mine.name = 'Changed after the save'
    const saved = findArtifact(next, { bundle: 'b', kind: 'workflow', id: 'flow' })
    expect(saved?.model).toMatchObject({ value: { name: 'One' } })
  })
})

describe('id differing from the manifest row', () => {
  it('loads with a warning naming both ids', async () => {
    const store = createMemoryStore({ ...BASE, 'b/flow/workflow.json': WORKFLOW.replace('"flow"', '"other"') })
    const ws = await openWorkspace(store)
    const artifact = findArtifact(ws, { bundle: 'b', kind: 'workflow', id: 'flow' })
    expect(artifact?.loadError).toBeNull()
    expect(artifact?.warnings).toEqual([
      {
        code: 'id_mismatch',
        message: `the file's id "other" differs from its manifest row id "flow"`,
        pointer: '/id',
      },
    ])
  })

  it('has no warning when the ids agree', async () => {
    const ws = await openWorkspace(createMemoryStore(BASE))
    expect(ws.bundles[0].artifacts.map((a) => a.warnings)).toEqual([[], []])
  })

  it('warns on the artifact after a save that changes the id, and after a create with another id', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    const ref = { bundle: 'b', kind: 'workflow', id: 'flow', version: '' }
    const saved = await saveArtifact(store, ws, ref, { id: 'moved', name: 'Flow', nodes: [], edges: [] })
    expect(findArtifact(saved, ref)?.warnings).toHaveLength(1)
    const created = await createArtifact(store, saved, {
      bundle: 'b',
      id: 'n',
      kind: 'task_template',
      path: 'n/task_template.json',
      value: { id: 'other' },
    })
    expect(findArtifact(created, { bundle: 'b', kind: 'task_template', id: 'n' })?.warnings).toEqual([
      {
        code: 'id_mismatch',
        message: `the file's id "other" differs from its manifest row id "n"`,
        pointer: '/id',
      },
    ])
  })
})

describe('members that are null in the file', () => {
  const FILES: Record<string, { kind: string; text: string }> = {
    'w.json': {
      kind: 'workflow',
      text: '{\n  "id": "w",\n  "name": null,\n  "nodes": [\n    { "id": "a", "type": "TASK", "task_template_id": null }\n  ],\n  "edges": [\n    { "id": "e", "source_id": "a", "target_id": "a", "condition": null }\n  ]\n}\n',
    },
    't.json': {
      kind: 'task_template',
      text: '{"id": "t", "type": null, "workflow_id": null, "render_config_id": null}\n',
    },
    's.json': {
      kind: 'subtask_template',
      text: '{"id": "s", "task_type": null, "output_namespace": null, "plugin_properties": null}\n',
    },
    's2.json': { kind: 'subtask_template', text: '{"id": "s2", "plugin_properties": [1, "x"]}\n' },
  }

  it.each(Object.entries(FILES))('loads %s and a no-op save leaves the file byte-identical', async (path, file) => {
    const id = (JSON.parse(file.text) as { id: string }).id
    const store = createMemoryStore({
      'b/manifest.json': JSON.stringify({ artifacts: [{ id, kind: file.kind, path }] }),
      [`b/${path}`]: file.text,
    })
    const ws = await openWorkspace(store)
    const ref = { bundle: 'b', kind: file.kind, id, version: '' }
    const artifact = findArtifact(ws, ref)
    expect(artifact?.loadError).toBeNull()
    if (!artifact?.model || !('value' in artifact.model)) throw new Error('model expected')

    const saved = await saveArtifact(store, ws, ref, artifact.model.value)
    expect(saved).toBe(ws)
    const [read] = await store.read([`b/${path}`])
    expect(read).toMatchObject({ text: file.text })
  })
})

describe('the plugin catalogue', () => {
  const DESCRIPTOR = JSON.stringify({
    schema: 'workflow-studio/plugin@1.0',
    taskType: 'MINE',
    title: 'Mine',
    source: 's',
    mode: 'sync',
    outputNamespace: 'optional',
    properties: { type: 'object', properties: {} },
  })

  it('loads the built-ins and the workspace descriptors in openWorkspace', async () => {
    const ws = await openWorkspace(createMemoryStore({ ...BASE, 'plugins/MINE.json': DESCRIPTOR }))
    expect(ws.plugins.problems).toEqual([])
    expect(ws.plugins.entries.map((e) => e.descriptor.taskType)).toContain('MINE')
    expect(ws.plugins.entries).toHaveLength(11)
  })

  it('carries the catalogue through save and create', async () => {
    const store = createMemoryStore(BASE)
    const ws = await openWorkspace(store)
    const saved = await saveArtifact(store, ws, ws.bundles[0].artifacts[0].ref, {
      id: 'flow',
      name: 'Other',
      nodes: [],
      edges: [],
    })
    expect(saved.plugins).toBe(ws.plugins)
  })

  it('does not read descriptors when a bundle is named plugins, and says so', async () => {
    const ws = await openWorkspace(
      createMemoryStore({
        'plugins/manifest.json': JSON.stringify({ artifacts: [] }),
        'plugins/MINE.json': DESCRIPTOR,
      }),
    )
    expect(ws.bundles.map((b) => b.name)).toEqual(['plugins'])
    expect(ws.plugins.problems).toEqual([
      expect.objectContaining({ path: 'plugins', code: 'descriptor_dir_is_bundle' }),
    ])
    expect(ws.plugins.entries).toHaveLength(10)
  })

  it('lists a failure to list descriptors as a problem and still opens', async () => {
    const store = createMemoryStore(BASE)
    const failing = {
      ...store,
      listDescriptorFiles: () => Promise.reject(new StudioError('not_a_directory', 'plugins is not a directory')),
    }
    const ws = await openWorkspace(failing)
    expect(ws.bundles).toHaveLength(1)
    expect(ws.plugins.problems).toEqual([expect.objectContaining({ path: 'plugins', code: 'not_a_directory' })])
  })

  it('shows each row of an existing bundle named plugins with the load error path_not_allowed', async () => {
    const ws = await openWorkspace(
      createMemoryStore({
        'plugins/manifest.json': JSON.stringify({
          artifacts: [{ id: 'a', kind: 'workflow', version: '', path: 'a.json' }],
        }),
        'plugins/a.json': '{}',
      }),
    )
    expect(ws.bundles[0].artifacts[0].loadError).toMatchObject({ code: 'path_not_allowed' })
  })

  it('refuses to start a bundle named plugins', async () => {
    await expect(initWorkspace(createMemoryStore({}), 'plugins')).rejects.toMatchObject({
      code: 'invalid_bundle_name',
    })
  })
})

describe('prepareArtifactSave', () => {
  it('returns a part with no write for unchanged content and the same workspace', async () => {
    const ws = await openWorkspace(createMemoryStore(BASE))
    const part = await prepareArtifactSave(
      ws,
      { bundle: 'b', kind: 'html_template', id: 'page', version: '' },
      '<p>hi</p>\n',
    )
    expect(part.writes).toEqual([])
    expect(part.workspace).toBe(ws)
    expect(part.base).toBe(ws)
  })

  it('does not call a store and marks the written source pending', async () => {
    const ws = await openWorkspace(createMemoryStore(BASE))
    const ref = { bundle: 'b', kind: 'html_template', id: 'page', version: '' }
    const part = await prepareArtifactSave(ws, ref, '<p>new</p>')
    expect(part.writes.map((w) => [w.path, w.text])).toEqual([['b/flow/page.gohtml', '<p>new</p>']])
    expect(part.writes[0].ifMatch).toBe(findArtifact(ws, ref)?.source?.etag)
    expect(part.summary).toBe('Update html_template page')
    expect(findArtifact(part.workspace, ref)?.source?.etag).toBe('pending')
    expect(findArtifact(ws, ref)?.source?.etag).not.toBe('pending')
  })

  it('refuses an unknown artifact', async () => {
    const ws = await openWorkspace(createMemoryStore(BASE))
    const e = await failure(prepareArtifactSave(ws, { bundle: 'b', kind: 'workflow', id: 'nope', version: '' }, {}))
    expect(e.code).toBe('unknown_artifact')
  })
})

describe('prepareCreateArtifacts', () => {
  const workflow = (id: string, path: string) => ({
    bundle: 'b',
    id,
    kind: 'workflow' as const,
    path,
    value: { id, name: id, nodes: [], edges: [] },
  })

  it('writes the new files in input order and one manifest write with every row appended', async () => {
    const ws = await openWorkspace(createMemoryStore(BASE))
    const part = await prepareCreateArtifacts(ws, [
      workflow('one', 'one/workflow.json'),
      workflow('two', 'two/workflow.json'),
    ])
    expect(part.writes.map((w) => w.path)).toEqual(['b/one/workflow.json', 'b/two/workflow.json', 'b/manifest.json'])
    expect(part.writes.map((w) => w.ifMatch).slice(0, 2)).toEqual([null, null])
    const manifest = JSON.parse(part.writes[2].text) as { artifacts: { id: string }[] }
    expect(manifest.artifacts.map((r) => r.id)).toEqual(['flow', 'page', 'one', 'two'])
    expect(part.summary).toBe('Add 2 artifacts')
    expect(part.refs.map((r) => r.id)).toEqual(['one', 'two'])
    expect(findArtifact(part.workspace, part.refs[1])?.source?.etag).toBe('pending')
  })

  it('refuses an id or a path given twice in the batch, and an existing id', async () => {
    const ws = await openWorkspace(createMemoryStore(BASE))
    const dup = await failure(prepareCreateArtifacts(ws, [workflow('one', 'a/w.json'), workflow('one', 'b/w.json')]))
    expect(dup.code).toBe('duplicate_artifact')
    expect(dup.message).toContain('one')
    const same = await failure(prepareCreateArtifacts(ws, [workflow('one', 'a/w.json'), workflow('two', 'a/w.json')]))
    expect(same.code).toBe('exists')
    const existing = await failure(prepareCreateArtifacts(ws, [workflow('flow', 'z/w.json')]))
    expect(existing.code).toBe('duplicate_artifact')
  })

  it('refuses the bundle manifest as an artifact path with invalid_path', async () => {
    const ws = await openWorkspace(createMemoryStore(BASE))
    const e = await failure(prepareCreateArtifacts(ws, [workflow('m', 'manifest.json')]))
    expect(e.code).toBe('invalid_path')
    expect(e.path).toBe('b/manifest.json')
    expect(e.message).toContain('manifest')
  })

  it('keeps the summary on one line when an id holds a line break', async () => {
    const ws = await openWorkspace(createMemoryStore(BASE))
    const part = await prepareCreateArtifacts(ws, [workflow('a\nb', 'x/w.json')])
    expect(part.summary).toBe('Add workflow a b')
  })

  it('is a no-op for an empty batch and refuses an unknown bundle', async () => {
    const ws = await openWorkspace(createMemoryStore(BASE))
    const part = await prepareCreateArtifacts(ws, [])
    expect(part.writes).toEqual([])
    expect(part.workspace).toBe(ws)
    const e = await failure(prepareCreateArtifacts(ws, [{ ...workflow('x', 'x/w.json'), bundle: 'nope' }]))
    expect(e.code).toBe('not_found')
  })
})
