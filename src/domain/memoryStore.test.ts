// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createMemoryStore, etagOf } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'

const BASE = { 'b/manifest.json': '{ "artifacts": [] }\n', 'b/a.json': '{}\n' }

async function failure(promise: Promise<unknown>): Promise<StudioError> {
  try {
    await promise
  } catch (e) {
    if (e instanceof StudioError) return e
    throw e
  }
  throw new Error('expected a StudioError')
}

describe('etagOf', () => {
  it('is "sha256:" and the hex digest of the UTF-8 text', async () => {
    expect(await etagOf('')).toBe('"sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"')
  })
})

describe('listBundles', () => {
  it('lists top-level directories holding manifest.json, sorted', async () => {
    const store = createMemoryStore({
      'z/manifest.json': '{}',
      'a/manifest.json': '{}',
      'a/b/manifest.json': '{}',
      'c/x.json': '{}',
    })
    expect(await store.listBundles()).toEqual(['a', 'z'])
  })
})

describe('read', () => {
  it('returns the exact text, a leading BOM included, with an etag', async () => {
    const store = createMemoryStore({ 'b/manifest.json': '﻿{}' })
    const [r] = await store.read(['b/manifest.json'])
    expect(r).toEqual({ path: 'b/manifest.json', ok: true, text: '﻿{}', etag: await etagOf('﻿{}') })
  })

  it('reports a missing file as not_found with its path', async () => {
    const [r] = await createMemoryStore(BASE).read(['b/none.json'])
    expect(r).toEqual({ path: 'b/none.json', ok: false, code: 'not_found', message: 'file not found: b/none.json' })
  })

  it('refuses a path the rules refuse', async () => {
    const [r] = await createMemoryStore(BASE).read(['../x.json'])
    expect(r).toMatchObject({ ok: false, code: 'outside_workspace' })
  })

  it('reads the .prettierrc', async () => {
    const [r] = await createMemoryStore({ '.prettierrc': '{}' }).read(['.prettierrc'])
    expect(r.ok).toBe(true)
  })

  it('returns an injected read error for the given path only', async () => {
    const store = createMemoryStore(BASE, { readErrors: { 'b/a.json': { code: 'not_utf8', message: 'not UTF-8' } } })
    const results = await store.read(['b/a.json', 'b/manifest.json'])
    expect(results[0]).toMatchObject({ ok: false, code: 'not_utf8', message: 'not UTF-8' })
    expect(results[1].ok).toBe(true)
  })
})

describe('applyChange', () => {
  it('writes every file, logs the change and returns the new etags', async () => {
    const store = createMemoryStore(BASE)
    const [before] = await store.read(['b/a.json'])
    const change = {
      writes: [
        { path: 'b/a.json', text: '{ "x": 1 }\n', ifMatch: before.ok ? before.etag : null },
        { path: 'b/new.json', text: '[]\n', ifMatch: null },
      ],
      summary: 'test',
    }
    const result = await store.applyChange(change)
    expect(result.revision).toBeNull()
    expect(result.files).toEqual([
      { path: 'b/a.json', etag: await etagOf('{ "x": 1 }\n') },
      { path: 'b/new.json', etag: await etagOf('[]\n') },
    ])
    expect(store.files()['b/a.json']).toBe('{ "x": 1 }\n')
    expect(store.changes()).toEqual([change])
  })

  it('creates a nested path without any directory step', async () => {
    const store = createMemoryStore(BASE)
    await store.applyChange({ writes: [{ path: 'b/x/y/w.json', text: '{}', ifMatch: null }], summary: 's' })
    expect(store.files()['b/x/y/w.json']).toBe('{}')
  })

  it('refuses an existing file when ifMatch is null', async () => {
    const store = createMemoryStore(BASE)
    const e = await failure(
      store.applyChange({ writes: [{ path: 'b/a.json', text: 'x', ifMatch: null }], summary: 's' }),
    )
    expect(e.code).toBe('exists')
    expect(store.changes()).toHaveLength(0)
  })

  it('reports a conflict after an outside change and keeps the outside text', async () => {
    const store = createMemoryStore(BASE)
    const [before] = await store.read(['b/a.json'])
    store.setFile('b/a.json', '{ "outside": true }')
    const ifMatch = before.ok ? before.etag : null
    const e = await failure(store.applyChange({ writes: [{ path: 'b/a.json', text: '{}', ifMatch }], summary: 's' }))
    expect(e.code).toBe('conflict')
    expect(store.files()['b/a.json']).toBe('{ "outside": true }')
    expect(store.changes()).toHaveLength(0)
  })

  it('refuses a change that writes the same path twice as bad_request, applying nothing', async () => {
    const store = createMemoryStore(BASE)
    const e = await failure(
      store.applyChange({
        writes: [
          { path: 'b/new.json', text: '1', ifMatch: null },
          { path: 'b/new.json', text: '2', ifMatch: null },
        ],
        summary: 's',
      }),
    )
    expect(e.code).toBe('bad_request')
    expect(store.files()['b/new.json']).toBeUndefined()
    expect(store.changes()).toHaveLength(0)
  })

  it('refuses a change that writes a path and a path beneath it as bad_request', async () => {
    for (const writes of [
      [
        { path: 'b/x', text: '1' },
        { path: 'b/x/y.json', text: '2' },
      ],
      [
        { path: 'b/x/y.json', text: '2' },
        { path: 'b/x', text: '1' },
      ],
    ]) {
      const e = await failure(
        createMemoryStore(BASE).applyChange({ writes: writes.map((w) => ({ ...w, ifMatch: null })), summary: 's' }),
      )
      expect(e.code).toBe('bad_request')
    }
  })

  it('allows two writes whose paths only share a name prefix', async () => {
    const store = createMemoryStore(BASE)
    await store.applyChange({
      writes: [
        { path: 'b/x.json', text: '1', ifMatch: null },
        { path: 'b/x.json.json', text: '2', ifMatch: null },
      ],
      summary: 's',
    })
    expect(Object.keys(store.files())).toContain('b/x.json.json')
  })

  it('is a conflict to update a file that does not exist', async () => {
    const e = await failure(
      createMemoryStore(BASE).applyChange({
        writes: [{ path: 'b/none.json', text: '{}', ifMatch: '"sha256:x"' }],
        summary: 's',
      }),
    )
    expect(e.code).toBe('conflict')
  })

  it('refuses a write under an existing file as not_a_directory', async () => {
    const e = await failure(
      createMemoryStore(BASE).applyChange({
        writes: [{ path: 'b/a.json/c.json', text: '{}', ifMatch: null }],
        summary: 's',
      }),
    )
    expect(e.code).toBe('not_a_directory')
  })

  it('applies nothing when the second write of a change fails', async () => {
    const store = createMemoryStore(BASE)
    const e = await failure(
      store.applyChange({
        writes: [
          { path: 'b/ok.json', text: '{}', ifMatch: null },
          { path: 'b/a.json', text: '{}', ifMatch: null },
        ],
        summary: 's',
      }),
    )
    expect(e.code).toBe('exists')
    expect(store.files()).toEqual(BASE)
  })

  it('refuses paths the write rules refuse', async () => {
    const store = createMemoryStore(BASE)
    const refuse = async (path: string) =>
      (await failure(store.applyChange({ writes: [{ path, text: 'x', ifMatch: null }], summary: 's' }))).code
    expect(await refuse('b/boto3/__init__.py')).toBe('path_not_allowed')
    expect(await refuse('b/../c.json')).toBe('outside_workspace')
    expect(await refuse('.prettierrc')).toBe('path_not_allowed')
  })

  it('refuses a write into a directory that is not a bundle', async () => {
    const e = await failure(
      createMemoryStore(BASE).applyChange({
        writes: [{ path: 'other/a.json', text: '{}', ifMatch: null }],
        summary: 's',
      }),
    )
    expect(e.code).toBe('path_not_allowed')
  })

  it('starts a bundle with a new manifest', async () => {
    const store = createMemoryStore(BASE)
    await store.applyChange({ writes: [{ path: 'fresh/manifest.json', text: '{}', ifMatch: null }], summary: 's' })
    expect(await store.listBundles()).toEqual(['b', 'fresh'])
  })

  it('refuses to start a bundle with a bad name or over existing files', async () => {
    const store = createMemoryStore({ ...BASE, 'busy/x.json': '{}' })
    const start = async (name: string) =>
      (
        await failure(
          store.applyChange({ writes: [{ path: `${name}/manifest.json`, text: '{}', ifMatch: null }], summary: 's' }),
        )
      ).code
    expect(await start('Bad')).toBe('path_not_allowed')
    expect(await start('busy')).toBe('path_not_allowed')
  })

  it('needs the workflow file to exist and be listed before a layout file is written', async () => {
    const listed = JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] })
    const store = createMemoryStore({ ...BASE, 'b/manifest.json': listed, 'b/w.json': '{}' })
    const layout = (path: string) => ({ writes: [{ path, text: '{}', ifMatch: null }], summary: 's' })
    const e = await failure(store.applyChange(layout('b/.layout/none.layout')))
    expect(e.code).toBe('path_not_allowed')
    await store.applyChange(layout('b/.layout/w.layout'))
    expect(store.files()['b/.layout/w.layout']).toBe('{}')
  })

  it('refuses a layout file beside a workflow the manifest does not list', async () => {
    const store = createMemoryStore({ ...BASE, 'b/w.json': '{}' })
    const e = await failure(
      store.applyChange({ writes: [{ path: 'b/.layout/w.layout', text: '{}', ifMatch: null }], summary: 's' }),
    )
    expect(e.code).toBe('path_not_allowed')
    expect(e.message).toContain('listed in the manifest: b/w.json')
  })

  it('refuses to read a layout file beside an unlisted workflow', async () => {
    const store = createMemoryStore({ ...BASE, 'b/w.json': '{}', 'b/.layout/w.layout': '{}' })
    const [r] = await store.read(['b/.layout/w.layout'])
    expect(r).toMatchObject({ ok: false, code: 'path_not_allowed' })
  })
})

describe('setFile', () => {
  it('replaces or deletes a file without logging a change', () => {
    const store = createMemoryStore(BASE)
    store.setFile('b/a.json', 'new')
    store.setFile('b/manifest.json', null)
    expect(store.files()).toEqual({ 'b/a.json': 'new' })
    expect(store.changes()).toHaveLength(0)
  })
})

describe('listDescriptorFiles', () => {
  it('lists plugins/<name>.json files, sorted, and nothing else', async () => {
    const store = createMemoryStore({
      'plugins/B.json': '{}',
      'plugins/A.json': '{}',
      'plugins/.hidden.json': '{}',
      'plugins/notes.txt': 'x',
      'plugins/sub/C.json': '{}',
      'b/plugins/D.json': '{}',
      'b/manifest.json': '{}',
    })
    expect(await store.listDescriptorFiles()).toEqual(['plugins/A.json', 'plugins/B.json'])
  })

  it('throws not_a_directory when plugins is a file', async () => {
    await expect(createMemoryStore({ plugins: 'x' }).listDescriptorFiles()).rejects.toMatchObject({
      code: 'not_a_directory',
    })
  })

  it('is empty without a plugins directory', async () => {
    expect(await createMemoryStore({ 'b/manifest.json': '{}' }).listDescriptorFiles()).toEqual([])
  })

  it('reads a descriptor but refuses to write under plugins/', async () => {
    const store = createMemoryStore({ 'plugins/A.json': '{}' })
    expect((await store.read(['plugins/A.json']))[0]).toMatchObject({ ok: true, text: '{}' })
    await expect(
      store.applyChange({ writes: [{ path: 'plugins/A.json', text: '{}', ifMatch: null }], summary: 's' }),
    ).rejects.toMatchObject({ code: 'path_not_allowed' })
  })
})
