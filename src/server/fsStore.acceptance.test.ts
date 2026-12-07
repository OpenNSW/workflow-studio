// @vitest-environment node
// Acceptance tests for #14 beyond tests.md: fsStore's layout rule checked against the workspace as the change leaves
// it (design.md Sequence 6, "Tests beside the code"). The memory store has the same cases in
// src/domain/memoryStore.acceptance.test.ts.
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FileWrite } from '@/shared/wire'
import { createFsStore, type FsStore } from './fsStore'

const EMPTY = '{ "artifacts": [] }\n'
const listing = (kind: string, path = 'f/w.json') =>
  JSON.stringify({ artifacts: [{ id: 'w', kind, version: '', path }] }) + '\n'
const LAYOUT = 'b/f/.layout/w.layout'
const WORKFLOW = 'b/f/w.json'
const REFUSAL = 'a layout file needs its workflow listed in the manifest: b/f/w.json'

let base: string
let root: string
let store: FsStore

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'fsstore-acceptance-')))
  root = join(base, 'ws')
  mkdirSync(root)
  store = createFsStore(root)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

function file(rel: string, text: string): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), text)
}

function etag(text: string): string {
  return `"sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}"`
}

/** Every file under the root with its text, so a refused change can be checked for leftovers. */
function snapshot(dir = root, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const rel = `${prefix}${e.name}`
    if (e.isDirectory()) Object.assign(out, snapshot(join(dir, e.name), `${rel}/`))
    else out[rel] = readFileSync(join(dir, e.name), 'utf8')
  }
  return out
}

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

describe('fsStore layout rule: writes', () => {
  it('D-F1: a workflow, the manifest that lists it and its layout are accepted in one change', async () => {
    file('b/manifest.json', EMPTY)
    await store.applyChange(
      change([
        { path: WORKFLOW, text: '{}', ifMatch: null },
        { path: 'b/manifest.json', text: listing('workflow'), ifMatch: etag(EMPTY) },
        { path: LAYOUT, text: '{}\n', ifMatch: null },
      ]),
    )
    expect(snapshot()).toEqual({ 'b/manifest.json': listing('workflow'), [WORKFLOW]: '{}', [LAYOUT]: '{}\n' })
  })

  it('D-F2: a workflow listed on disk whose file the same change writes accepts its layout', async () => {
    file('b/manifest.json', listing('workflow'))
    await store.applyChange(
      change([
        { path: WORKFLOW, text: '{}', ifMatch: null },
        { path: LAYOUT, text: '{}\n', ifMatch: null },
      ]),
    )
    expect(readFileSync(join(root, LAYOUT), 'utf8')).toBe('{}\n')
  })

  it('D-F3: a workflow and its layout with no manifest row are refused; nothing is written', async () => {
    file('b/manifest.json', EMPTY)
    const before = snapshot()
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
    expect(snapshot()).toEqual(before)
  })

  it('D-F4: a manifest written in the change that lists the path as another kind, plus a layout, is refused', async () => {
    file('b/manifest.json', EMPTY)
    file(WORKFLOW, '{}')
    const before = snapshot()
    const e = await failure(
      store.applyChange(
        change([
          { path: 'b/manifest.json', text: listing('task_template'), ifMatch: etag(EMPTY) },
          { path: LAYOUT, text: '{}\n', ifMatch: null },
        ]),
      ),
    )
    expect(e.code).toBe('path_not_allowed')
    expect(snapshot()).toEqual(before)
  })

  it('D-F5: a manifest written in the change that drops the workflow row refuses its layout', async () => {
    const listed = listing('workflow')
    file('b/manifest.json', listed)
    file(WORKFLOW, '{}')
    const before = snapshot()
    const e = await failure(
      store.applyChange(
        change([
          { path: 'b/manifest.json', text: EMPTY, ifMatch: etag(listed) },
          { path: LAYOUT, text: '{}\n', ifMatch: null },
        ]),
      ),
    )
    expect(e.code).toBe('path_not_allowed')
    expect(snapshot()).toEqual(before)
  })

  it('D-F6: a new bundle’s manifest plus an artifact is still refused', async () => {
    file('b/manifest.json', EMPTY)
    const before = snapshot()
    const e = await failure(
      store.applyChange(
        change([
          { path: 'n/manifest.json', text: listing('workflow'), ifMatch: null },
          { path: 'n/f/w.json', text: '{}', ifMatch: null },
        ]),
      ),
    )
    expect(e.code).toBe('path_not_allowed')
    expect(snapshot()).toEqual(before)
  })
})

describe('fsStore layout rule: reads', () => {
  it('D-F7: reading a layout beside an unlisted workflow is path_not_allowed; beside a listed one it reads', async () => {
    file('b/manifest.json', EMPTY)
    file(WORKFLOW, '{}')
    file(LAYOUT, '{}\n')
    expect((await store.read([LAYOUT]))[0]).toMatchObject({ path: LAYOUT, ok: false, code: 'path_not_allowed' })

    file('b/manifest.json', listing('workflow'))
    expect((await store.read([LAYOUT]))[0]).toEqual({ path: LAYOUT, ok: true, text: '{}\n', etag: etag('{}\n') })
  })
})
