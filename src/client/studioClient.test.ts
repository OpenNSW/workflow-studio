// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { StudioError } from '@/domain/storage'
import { createStudioClient } from './studioClient'

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

/** A fake API: answers by route from `routes`, and records calls. */
function api(routes: Record<string, (body: Record<string, unknown>) => Response>) {
  const calls: { route: string; body: Record<string, unknown> }[] = []
  const fn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const route = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const body = JSON.parse(init?.body as string) as Record<string, unknown>
    calls.push({ route, body })
    const handler = routes[route]
    return Promise.resolve(handler ? handler(body) : reply({ error: { code: 'bad_request', message: route } }, 400))
  })
  return { fn: fn as unknown as typeof fetch, calls }
}

const MANIFEST = JSON.stringify({ artifacts: [{ id: 'wf', kind: 'workflow', version: '', path: 'f/w.json' }] })
const WORKFLOW = JSON.stringify({ id: 'wf', nodes: [], edges: [] })

const readFrom = (files: Record<string, string>) => (body: Record<string, unknown>) =>
  reply({
    files: (body.paths as string[]).map((path) =>
      path in files
        ? { path, ok: true, text: files[path], etag: `"${path}"` }
        : { path, ok: false, code: 'not_found', message: `file not found: ${path}` },
    ),
  })

describe('createStudioClient.open', () => {
  it('opens the path, then loads the workspace through an http store on the returned root', async () => {
    const { fn, calls } = api({
      '/api/workspace/open': () => reply({ root: '/ws', selectedBundle: 'b' }),
      '/api/fs/bundles': () => reply({ bundles: ['b'] }),
      '/api/fs/read': readFrom({ 'b/manifest.json': MANIFEST, 'b/f/w.json': WORKFLOW }),
    })
    const opened = await createStudioClient({ token: 't', fetchFn: fn }).open('/ws/b')
    expect(opened.root).toBe('/ws')
    expect(opened.selectedBundle).toBe('b')
    expect(opened.workspace.bundles.map((b) => b.name)).toEqual(['b'])
    expect(opened.workspace.bundles[0].artifacts).toHaveLength(1)
    expect(opened.workspace.bundles[0].artifacts[0].loadError).toBeNull()
    expect(calls[0]).toEqual({ route: '/api/workspace/open', body: { path: '/ws/b' } })
    expect(calls.slice(1).every((c) => c.body.root === '/ws')).toBe(true)
  })

  it('passes a server refusal on as a StudioError', async () => {
    const { fn } = api({
      '/api/workspace/open': () => reply({ error: { code: 'no_bundles', message: 'No bundles at the top' } }, 400),
    })
    await expect(createStudioClient({ token: 't', fetchFn: fn }).open('/x')).rejects.toMatchObject({
      code: 'no_bundles',
      message: 'No bundles at the top',
    })
  })
})

describe('createStudioClient.create', () => {
  it('creates the directory, writes the first bundle manifest and returns the workspace', async () => {
    const written: Record<string, unknown>[] = []
    const files: Record<string, string> = {}
    const { fn } = api({
      '/api/workspace/create': () => reply({ root: '/new', selectedBundle: null }),
      '/api/fs/bundles': () => reply({ bundles: Object.keys(files).map((p) => p.split('/')[0]) }),
      '/api/fs/read': readFrom(files),
      '/api/fs/change': (body) => {
        const writes = (body.change as { writes: { path: string; text: string }[] }).writes
        for (const w of writes) {
          files[w.path] = w.text
          written.push(w)
        }
        return reply({ files: writes.map((w) => ({ path: w.path, etag: '"e"' })), revision: null })
      },
    })
    const created = await createStudioClient({ token: 't', fetchFn: fn }).create('/new', 'demo')
    expect(written).toMatchObject([{ path: 'demo/manifest.json', text: '{ "artifacts": [] }\n', ifMatch: null }])
    expect(created.root).toBe('/new')
    expect(created.selectedBundle).toBe('demo')
    expect(created.workspace.bundles.map((b) => b.name)).toEqual(['demo'])
  })

  it('refuses a bad bundle name before any request', async () => {
    const { fn, calls } = api({})
    const client = createStudioClient({ token: 't', fetchFn: fn })
    for (const name of ['', 'Demo', 'a b', '-x', '../x']) {
      await expect(client.create('/new', name)).rejects.toBeInstanceOf(StudioError)
      await expect(client.create('/new', name)).rejects.toMatchObject({ code: 'invalid_bundle_name' })
    }
    expect(calls).toHaveLength(0)
  })

  it('passes a not_empty refusal on', async () => {
    const { fn } = api({
      '/api/workspace/create': () => reply({ error: { code: 'not_empty', message: '/new is not empty' } }, 409),
    })
    await expect(createStudioClient({ token: 't', fetchFn: fn }).create('/new', 'demo')).rejects.toMatchObject({
      code: 'not_empty',
    })
  })
})
