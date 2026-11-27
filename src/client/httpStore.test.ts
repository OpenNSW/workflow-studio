// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { StudioError } from '@/domain/storage'
import { createApiCaller, createHttpStore } from './httpStore'

function reply(status: number, body: unknown): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
}

function fetchOf(...responses: (Response | Error)[]) {
  const queue = [...responses]
  const calls: { route: string; headers: Record<string, string>; body: Record<string, unknown> }[] = []
  const fn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      route: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      headers: init?.headers as Record<string, string>,
      body: JSON.parse(init?.body as string) as Record<string, unknown>,
    })
    const next = queue.shift()
    if (next === undefined) throw new Error('no more responses')
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next)
  })
  return { fn: fn as unknown as typeof fetch, calls }
}

async function failure(p: Promise<unknown>): Promise<StudioError> {
  try {
    await p
  } catch (e) {
    if (e instanceof StudioError) return e
    throw e
  }
  throw new Error('expected a failure')
}

describe('createApiCaller', () => {
  it('POSTs JSON with the session token and returns the payload', async () => {
    const { fn, calls } = fetchOf(reply(200, { ok: 1 }))
    expect(await createApiCaller({ token: 'tok', fetchFn: fn })('/api/x', { a: 1 })).toEqual({ ok: 1 })
    expect(calls[0]).toEqual({
      route: '/api/x',
      headers: { 'Content-Type': 'application/json', 'X-Studio-Token': 'tok' },
      body: { a: 1 },
    })
  })

  it('turns an error body into a StudioError with code, message and path', async () => {
    const { fn } = fetchOf(reply(409, { error: { code: 'conflict', message: 'changed', path: 'b/a.json' } }))
    const e = await failure(createApiCaller({ token: 't', fetchFn: fn })('/api/x', {}))
    expect(e).toMatchObject({ code: 'conflict', message: 'changed', path: 'b/a.json' })
  })

  it('reports the server as unreachable when fetch fails or the body is not JSON', async () => {
    const down = await failure(
      createApiCaller({ token: 't', fetchFn: fetchOf(new TypeError('fetch failed')).fn })('/a', {}),
    )
    expect(down.code).toBe('unreachable')
    expect(down.message).toContain('pnpm dev')
    const html = await failure(createApiCaller({ token: 't', fetchFn: fetchOf(reply(404, '<html>')).fn })('/a', {}))
    expect(html.code).toBe('unreachable')
  })

  it('reports io for an error status without the error shape', async () => {
    const e = await failure(createApiCaller({ token: 't', fetchFn: fetchOf(reply(500, { oops: true })).fn })('/a', {}))
    expect(e).toMatchObject({ code: 'io' })
    expect(e.message).toContain('500')
  })

  it('passes the bad_token message through', async () => {
    const message = 'The session token is missing or out of date; open the link printed in the terminal'
    const { fn } = fetchOf(reply(403, { error: { code: 'bad_token', message } }))
    expect(await failure(createApiCaller({ token: 't', fetchFn: fn })('/a', {}))).toMatchObject({
      code: 'bad_token',
      message,
    })
  })
})

describe('createHttpStore', () => {
  it('lists bundles for its root', async () => {
    const { fn, calls } = fetchOf(reply(200, { bundles: ['a', 'b'] }))
    expect(await createHttpStore('/ws', { token: 't', fetchFn: fn }).listBundles()).toEqual(['a', 'b'])
    expect(calls[0]).toMatchObject({ route: '/api/fs/bundles', body: { root: '/ws' } })
  })

  it('lists descriptor files for its root', async () => {
    const { fn, calls } = fetchOf(reply(200, { files: ['plugins/A.json'] }))
    expect(await createHttpStore('/ws', { token: 't', fetchFn: fn }).listDescriptorFiles()).toEqual(['plugins/A.json'])
    expect(calls[0]).toMatchObject({ route: '/api/fs/descriptors', body: { root: '/ws' } })
  })

  it('passes a listing failure through as a StudioError', async () => {
    const { fn } = fetchOf(reply(409, { error: { code: 'not_a_directory', message: 'plugins is not a directory' } }))
    expect(await failure(createHttpStore('/ws', { token: 't', fetchFn: fn }).listDescriptorFiles())).toMatchObject({
      code: 'not_a_directory',
    })
  })

  it('reads paths and applies changes', async () => {
    const files = [{ path: 'b/a.json', ok: true, text: '{}', etag: '"e"' }]
    const { fn, calls } = fetchOf(reply(200, { files }), reply(200, { files: [], revision: null }))
    const store = createHttpStore('/ws', { token: 't', fetchFn: fn })
    expect(await store.read(['b/a.json'])).toEqual(files)
    const change = { writes: [{ path: 'b/a.json', text: '{}', ifMatch: null }], summary: 's' }
    expect(await store.applyChange(change)).toEqual({ files: [], revision: null })
    expect(calls[0].body).toEqual({ root: '/ws', paths: ['b/a.json'] })
    expect(calls[1]).toMatchObject({ route: '/api/fs/change', body: { root: '/ws', change } })
  })

  it('reads in chunks of 5000 paths and keeps the order', async () => {
    const paths = Array.from({ length: 5001 }, (_, i) => `b/${i}.json`)
    const answer = (chunk: string[]) =>
      reply(200, { files: chunk.map((path) => ({ path, ok: false, code: 'not_found', message: '' })) })
    const { fn, calls } = fetchOf(answer(paths.slice(0, 5000)), answer(paths.slice(5000)))
    const results = await createHttpStore('/ws', { token: 't', fetchFn: fn }).read(paths)
    expect(calls.map((c) => (c.body.paths as string[]).length)).toEqual([5000, 1])
    expect(results.map((r) => r.path)).toEqual(paths)
  })

  it('opens the root again once on no_workspace and retries', async () => {
    const lost = reply(409, { error: { code: 'no_workspace', message: 'open it first' } })
    const { fn, calls } = fetchOf(
      lost,
      reply(200, { root: '/ws', selectedBundle: null }),
      reply(200, { bundles: ['b'] }),
    )
    expect(await createHttpStore('/ws', { token: 't', fetchFn: fn }).listBundles()).toEqual(['b'])
    expect(calls.map((c) => c.route)).toEqual(['/api/fs/bundles', '/api/workspace/open', '/api/fs/bundles'])
    expect(calls[1].body).toEqual({ path: '/ws' })
  })

  it('gives up when the retry fails too, and does not retry other errors', async () => {
    const lost = () => reply(409, { error: { code: 'no_workspace', message: 'open it first' } })
    const twice = fetchOf(lost(), reply(200, { root: '/ws', selectedBundle: null }), lost())
    expect((await failure(createHttpStore('/ws', { token: 't', fetchFn: twice.fn }).listBundles())).code).toBe(
      'no_workspace',
    )
    expect(twice.calls).toHaveLength(3)

    const once = fetchOf(reply(403, { error: { code: 'bad_token', message: 'x' } }))
    expect((await failure(createHttpStore('/ws', { token: 't', fetchFn: once.fn }).listBundles())).code).toBe(
      'bad_token',
    )
    expect(once.calls).toHaveLength(1)
  })

  it('surfaces a failed re-open', async () => {
    const lost = reply(409, { error: { code: 'no_workspace', message: 'x' } })
    const gone = reply(404, { error: { code: 'not_found', message: 'gone' } })
    const { fn } = fetchOf(lost, gone)
    expect((await failure(createHttpStore('/ws', { token: 't', fetchFn: fn }).listBundles())).code).toBe('not_found')
  })
})
