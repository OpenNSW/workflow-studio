// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApiHandler } from './apiHandler.ts'
import { createLoopbackFetch } from './testing.ts'

let home: string
let root: string
let studio: string
let call: (route: string, body: unknown) => Promise<{ status: number; json: Record<string, unknown> }>

function setup(extra: { maxFileBytes?: number } = {}) {
  const handler = createApiHandler({ studioRoot: studio, homeDir: home, ...extra })
  const fetchFn = createLoopbackFetch(handler)
  call = async (route, body) => {
    const res = await fetchFn(route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
    return { status: res.status, json: (await res.json()) as Record<string, unknown> }
  }
  return handler
}

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'api-handler-')))
  studio = join(home, 'studio')
  mkdirSync(studio)
  root = join(home, 'ws')
  mkdirSync(join(root, 'b'), { recursive: true })
  writeFileSync(join(root, 'b/manifest.json'), '{ "artifacts": [] }\n')
  setup()
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('POST /api/fs/descriptors', () => {
  it('lists the root plugins/*.json files of an open workspace', async () => {
    mkdirSync(join(root, 'plugins'))
    writeFileSync(join(root, 'plugins/B.json'), '{}')
    writeFileSync(join(root, 'plugins/A.json'), '{}')
    writeFileSync(join(root, 'plugins/readme.md'), 'x')
    await call('/api/workspace/open', { path: root })
    expect(await call('/api/fs/descriptors', { root })).toEqual({
      status: 200,
      json: { files: ['plugins/A.json', 'plugins/B.json'] },
    })
  })

  it('answers an empty list without a plugins directory', async () => {
    await call('/api/workspace/open', { path: root })
    expect((await call('/api/fs/descriptors', { root })).json).toEqual({ files: [] })
  })

  it('answers 409 not_a_directory when plugins is a file', async () => {
    writeFileSync(join(root, 'plugins'), 'x')
    await call('/api/workspace/open', { path: root })
    const res = await call('/api/fs/descriptors', { root })
    expect(res.status).toBe(409)
    expect(res.json).toMatchObject({ error: { code: 'not_a_directory' } })
  })

  it('answers 409 no_workspace for a root that was not opened', async () => {
    expect((await call('/api/fs/descriptors', { root })).json).toMatchObject({ error: { code: 'no_workspace' } })
  })

  it('refuses a change under plugins/ with 403', async () => {
    await call('/api/workspace/open', { path: root })
    const res = await call('/api/fs/change', {
      root,
      change: { writes: [{ path: 'plugins/A.json', text: '{}\n', ifMatch: null }], summary: 's' },
    })
    expect(res.status).toBe(403)
    expect(res.json).toMatchObject({ error: { code: 'path_not_allowed' } })
  })
})

describe('createApiHandler', () => {
  it('opens a workspace and then answers bundles, read and change for that root', async () => {
    expect(await call('/api/workspace/open', { path: join(root, 'b') })).toEqual({
      status: 200,
      json: { root, selectedBundle: 'b' },
    })
    expect((await call('/api/fs/bundles', { root })).json).toEqual({ bundles: ['b'] })

    const read = await call('/api/fs/read', { root, paths: ['b/manifest.json', 'b/missing.json'] })
    expect(read.status).toBe(200)
    expect(read.json.files).toMatchObject([
      { ok: true, text: '{ "artifacts": [] }\n' },
      { ok: false, code: 'not_found' },
    ])

    const change = await call('/api/fs/change', {
      root,
      change: { writes: [{ path: 'b/x.json', text: '{}\n', ifMatch: null }], summary: 's' },
    })
    expect(change.status).toBe(200)
    expect(change.json).toMatchObject({ revision: null, files: [{ path: 'b/x.json' }] })
    expect(readFileSync(join(root, 'b/x.json'), 'utf8')).toBe('{}\n')
  })

  it('creates a workspace directory and adds it to the allowlist', async () => {
    const dir = join(home, 'fresh')
    expect(await call('/api/workspace/create', { path: dir })).toEqual({
      status: 200,
      json: { root: dir, selectedBundle: null },
    })
    expect((await call('/api/fs/bundles', { root: dir })).json).toEqual({ bundles: [] })
  })

  it('answers no_workspace for a root that was not opened, including after a new handler', async () => {
    const r = await call('/api/fs/bundles', { root })
    expect(r).toMatchObject({ status: 409, json: { error: { code: 'no_workspace' } } })
    await call('/api/workspace/open', { path: root })
    setup()
    expect((await call('/api/fs/bundles', { root })).status).toBe(409)
  })

  it('refuses a root that was never accepted even when it exists', async () => {
    await call('/api/workspace/open', { path: root })
    const other = join(home, 'other')
    mkdirSync(join(other, 'c'), { recursive: true })
    writeFileSync(join(other, 'c/manifest.json'), '{}')
    expect((await call('/api/fs/read', { root: other, paths: ['c/manifest.json'] })).status).toBe(409)
  })

  it('maps open errors to their statuses', async () => {
    expect((await call('/api/workspace/open', { path: 'relative' })).status).toBe(400)
    expect((await call('/api/workspace/open', { path: join(home, 'nope') })).status).toBe(404)
    expect((await call('/api/workspace/open', { path: home })).json).toMatchObject({
      error: { code: 'root_not_allowed' },
    })
    expect((await call('/api/workspace/create', { path: root })).status).toBe(409)
  })

  it('maps change errors to their statuses', async () => {
    await call('/api/workspace/open', { path: root })
    const write = (path: string, ifMatch: string | null) => ({
      root,
      change: { writes: [{ path, text: '{}', ifMatch }], summary: 's' },
    })
    expect((await call('/api/fs/change', write('b/manifest.json', null))).status).toBe(409)
    expect((await call('/api/fs/change', write('b/manifest.json', '"sha256:00"'))).json).toMatchObject({
      error: { code: 'conflict' },
    })
    expect((await call('/api/fs/change', write('../x.json', null))).status).toBe(403)
    expect((await call('/api/fs/change', write('b/x.py', null))).json).toMatchObject({
      error: { code: 'path_not_allowed' },
    })
  })

  it('rejects malformed bodies with bad_request', async () => {
    await call('/api/workspace/open', { path: root })
    for (const [route, body] of [
      ['/api/workspace/open', {}],
      ['/api/workspace/open', { path: 5 }],
      ['/api/fs/bundles', {}],
      ['/api/fs/read', { root, paths: 'b/x.json' }],
      ['/api/fs/read', { root, paths: [1] }],
      ['/api/fs/read', { root, paths: Array.from({ length: 5001 }, () => 'b/x.json') }],
      ['/api/fs/change', { root }],
      ['/api/fs/change', { root, change: { writes: [{ path: 'b/x.json', text: 5, ifMatch: null }], summary: 's' } }],
      ['/api/fs/change', { root, change: { writes: [{ path: 'b/x.json', text: '', ifMatch: 5 }], summary: 's' } }],
      ['/api/fs/change', { root, change: { writes: [7], summary: 's' } }],
      ['/api/fs/change', { root, change: { writes: [], summary: 's' } }],
      ['/api/unknown', {}],
      ['/api/workspace/open', '{ not json'],
      ['/api/workspace/open', '[1]'],
    ] as [string, unknown][]) {
      const res = await call(route, body)
      expect(res.status, `${route} ${JSON.stringify(body).slice(0, 60)}`).toBe(400)
      expect(res.json).toMatchObject({ error: { code: 'bad_request' } })
    }
  })

  it('answers too_large for a body above the cap', async () => {
    setup()
    const res = await call('/api/workspace/open', JSON.stringify({ path: root, pad: 'x' }))
    expect(res.status).toBe(200)
    const handler = createApiHandler({ studioRoot: studio, homeDir: home })
    const big = new Request('http://localhost:5173/api/workspace/open', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'localhost:5173',
        origin: 'http://localhost:5173',
        'content-length': String(65 * 1024 * 1024),
      },
      body: '{}',
    })
    const out = await handler(big, { remoteAddress: '127.0.0.1' })
    expect(out.status).toBe(413)
  })

  it('runs the guard before touching anything: a foreign Origin gives forbidden and no side effect', async () => {
    const handler = createApiHandler({ studioRoot: studio, homeDir: home })
    const foreign = (route: string, init: RequestInit) => {
      const req = new Request(new URL(route, 'http://localhost:5173'), init)
      const headers = new Headers(req.headers)
      headers.set('host', 'localhost:5173')
      headers.set('origin', 'http://evil.example.com')
      return handler(new Request(req, { headers }), { remoteAddress: '127.0.0.1' })
    }
    const dir = join(home, 'should-not-exist')
    const res = await foreign('/api/workspace/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: dir }),
    })
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: { code: 'forbidden' } })
    expect(() => readFileSync(dir)).toThrow()
  })

  it('answers 405 to a GET', async () => {
    const handler = createApiHandler({ studioRoot: studio, homeDir: home })
    const res = await createLoopbackFetch(handler)('/api/fs/bundles')
    expect(res.status).toBe(405)
  })

  it('applies the file size cap from its options', async () => {
    setup({ maxFileBytes: 8 })
    await call('/api/workspace/open', { path: root })
    const res = await call('/api/fs/change', {
      root,
      change: { writes: [{ path: 'b/x.json', text: '0123456789', ifMatch: null }], summary: 's' },
    })
    expect(res).toMatchObject({ status: 413, json: { error: { code: 'too_large' } } })
  })
})
