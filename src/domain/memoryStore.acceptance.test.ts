// Acceptance tests for #14 beyond tests.md: the memory store's layout rule (design.md Sequence 6, "Tests beside the
// code"). A layout file needs its workflow to exist and be listed as a workflow in its bundle's manifest, both as the
// change leaves them; a read needs the same of the files as they are. fsStore.acceptance.test.ts holds the same cases.
import { describe, expect, it } from 'vitest'
import { createMemoryStore, etagOf } from '@/domain/memoryStore'
import type { FileWrite } from '@/domain/storage'

const EMPTY = '{ "artifacts": [] }\n'
const listing = (kind: string, path = 'f/w.json') =>
  JSON.stringify({ artifacts: [{ id: 'w', kind, version: '', path }] }) + '\n'
const LAYOUT = 'b/f/.layout/w.layout'
const WORKFLOW = 'b/f/w.json'
const REFUSAL = 'a layout file needs its workflow listed in the manifest: b/f/w.json'

async function failure(p: Promise<unknown>): Promise<{ code: string; message: string; path?: string }> {
  try {
    await p
  } catch (e) {
    return e as { code: string; message: string; path?: string }
  }
  throw new Error('expected a failure')
}

function change(writes: FileWrite[]) {
  return { writes, summary: 's' }
}

describe('memory store layout rule: writes', () => {
  it('D-M1: a workflow, the manifest that lists it and its layout are accepted in one change', async () => {
    const store = createMemoryStore({ 'b/manifest.json': EMPTY })
    await store.applyChange(
      change([
        { path: WORKFLOW, text: '{}', ifMatch: null },
        { path: 'b/manifest.json', text: listing('workflow'), ifMatch: await etagOf(EMPTY) },
        { path: LAYOUT, text: '{}\n', ifMatch: null },
      ]),
    )
    expect(store.files()[LAYOUT]).toBe('{}\n')
    expect(store.files()[WORKFLOW]).toBe('{}')
  })

  it('D-M2: a workflow listed on disk whose file the same change writes accepts its layout', async () => {
    const store = createMemoryStore({ 'b/manifest.json': listing('workflow') })
    await store.applyChange(
      change([
        { path: WORKFLOW, text: '{}', ifMatch: null },
        { path: LAYOUT, text: '{}\n', ifMatch: null },
      ]),
    )
    expect(store.files()[LAYOUT]).toBe('{}\n')
  })

  it('D-M3: a workflow and its layout with no manifest row are refused; nothing is written', async () => {
    const initial = { 'b/manifest.json': EMPTY }
    const store = createMemoryStore(initial)
    const e = await failure(
      store.applyChange(
        change([
          { path: WORKFLOW, text: '{}', ifMatch: null },
          { path: LAYOUT, text: '{}\n', ifMatch: null },
        ]),
      ),
    )
    expect(e.code).toBe('path_not_allowed')
    expect(e.message).toBe(REFUSAL)
    expect(e.path).toBe(LAYOUT)
    expect(store.files()).toEqual(initial)
    expect(store.changes()).toHaveLength(0)
  })

  it('D-M4: a workflow file on disk that the manifest does not list gets no layout', async () => {
    const initial = { 'b/manifest.json': EMPTY, [WORKFLOW]: '{}' }
    const store = createMemoryStore(initial)
    const e = await failure(store.applyChange(change([{ path: LAYOUT, text: '{}\n', ifMatch: null }])))
    expect(e.code).toBe('path_not_allowed')
    expect(e.message).toBe(REFUSAL)
    expect(store.files()).toEqual(initial)
  })

  it('D-M5: a listed workflow on disk accepts a layout; a listed workflow whose file is missing does not', async () => {
    const store = createMemoryStore({ 'b/manifest.json': listing('workflow'), [WORKFLOW]: '{}' })
    await store.applyChange(change([{ path: LAYOUT, text: '{}\n', ifMatch: null }]))
    expect(store.files()[LAYOUT]).toBe('{}\n')

    const missing = createMemoryStore({ 'b/manifest.json': listing('workflow') })
    expect((await failure(missing.applyChange(change([{ path: LAYOUT, text: '{}\n', ifMatch: null }])))).code).toBe(
      'path_not_allowed',
    )
  })

  it('D-M6: a manifest written in the change that lists the path as another kind, plus a layout, is refused', async () => {
    const initial = { 'b/manifest.json': EMPTY, [WORKFLOW]: '{}' }
    const store = createMemoryStore(initial)
    const e = await failure(
      store.applyChange(
        change([
          { path: 'b/manifest.json', text: listing('task_template'), ifMatch: await etagOf(EMPTY) },
          { path: LAYOUT, text: '{}\n', ifMatch: null },
        ]),
      ),
    )
    expect(e.code).toBe('path_not_allowed')
    expect(store.files()).toEqual(initial)
  })

  it('D-M7: a manifest written in the change that drops the workflow row refuses its layout', async () => {
    const listed = listing('workflow')
    const initial = { 'b/manifest.json': listed, [WORKFLOW]: '{}' }
    const store = createMemoryStore(initial)
    const e = await failure(
      store.applyChange(
        change([
          { path: 'b/manifest.json', text: EMPTY, ifMatch: await etagOf(listed) },
          { path: LAYOUT, text: '{}\n', ifMatch: null },
        ]),
      ),
    )
    expect(e.code).toBe('path_not_allowed')
    expect(store.files()).toEqual(initial)
  })

  it('D-M8: a new bundle’s manifest plus an artifact is still refused', async () => {
    const initial = { 'b/manifest.json': EMPTY }
    const store = createMemoryStore(initial)
    const e = await failure(
      store.applyChange(
        change([
          { path: 'n/manifest.json', text: listing('workflow'), ifMatch: null },
          { path: 'n/f/w.json', text: '{}', ifMatch: null },
        ]),
      ),
    )
    expect(e.code).toBe('path_not_allowed')
    expect(store.files()).toEqual(initial)
  })
})

describe('memory store layout rule: reads', () => {
  it('D-M9: reading a layout beside an unlisted workflow is path_not_allowed; beside a listed one it reads', async () => {
    const unlisted = createMemoryStore({ 'b/manifest.json': EMPTY, [WORKFLOW]: '{}', [LAYOUT]: '{}\n' })
    const [refused] = await unlisted.read([LAYOUT])
    expect(refused).toMatchObject({ path: LAYOUT, ok: false, code: 'path_not_allowed', message: REFUSAL })

    const otherKind = createMemoryStore({
      'b/manifest.json': listing('task_template'),
      [WORKFLOW]: '{}',
      [LAYOUT]: '{}\n',
    })
    expect((await otherKind.read([LAYOUT]))[0]).toMatchObject({ ok: false, code: 'path_not_allowed' })

    const noWorkflowFile = createMemoryStore({ 'b/manifest.json': listing('workflow'), [LAYOUT]: '{}\n' })
    expect((await noWorkflowFile.read([LAYOUT]))[0]).toMatchObject({ ok: false, code: 'path_not_allowed' })

    const listed = createMemoryStore({ 'b/manifest.json': listing('workflow'), [WORKFLOW]: '{}', [LAYOUT]: '{}\n' })
    expect((await listed.read([LAYOUT]))[0]).toEqual({
      path: LAYOUT,
      ok: true,
      text: '{}\n',
      etag: await etagOf('{}\n'),
    })

    const absent = createMemoryStore({ 'b/manifest.json': listing('workflow'), [WORKFLOW]: '{}' })
    expect((await absent.read([LAYOUT]))[0]).toMatchObject({ ok: false, code: 'not_found' })
  })
})
