// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createLoopbackFetch } from './testing.ts'

function recorder() {
  const seen: { url: string; headers: Headers; body: string; peer: string | undefined }[] = []
  const handler = async (req: Request, peer: { remoteAddress: string | undefined }) => {
    seen.push({ url: req.url, headers: req.headers, body: await req.text(), peer: peer.remoteAddress })
    return new Response('{}')
  }
  return { seen, handler }
}

describe('createLoopbackFetch', () => {
  it('resolves a relative route against the origin and supplies Host, Origin and a loopback peer', async () => {
    const { seen, handler } = recorder()
    await createLoopbackFetch(handler, { token: 't' })('/api/fs/read', { method: 'POST', body: '{"a":1}' })
    expect(seen[0].url).toBe('http://localhost:5173/api/fs/read')
    expect(seen[0].headers.get('host')).toBe('localhost:5173')
    expect(seen[0].headers.get('origin')).toBe('http://localhost:5173')
    expect(seen[0].headers.get('x-studio-token')).toBe('t')
    expect(seen[0].body).toBe('{"a":1}')
    expect(seen[0].peer).toBe('127.0.0.1')
  })

  it('sends no token header for null or when no token is given, and an empty one when it is empty', async () => {
    const { seen, handler } = recorder()
    await createLoopbackFetch(handler, { token: null })('/x', { method: 'POST', body: '{}' })
    await createLoopbackFetch(handler)('/x', { method: 'POST', body: '{}' })
    await createLoopbackFetch(handler, { token: '' })('/x', { method: 'POST', body: '{}' })
    expect(seen.map((s) => s.headers.get('x-studio-token'))).toEqual([null, null, ''])
  })

  it('uses another origin when given and keeps the caller headers', async () => {
    const { seen, handler } = recorder()
    await createLoopbackFetch(handler, { origin: 'http://127.0.0.1:4173' })('/x', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    expect(seen[0].headers.get('host')).toBe('127.0.0.1:4173')
    expect(seen[0].headers.get('origin')).toBe('http://127.0.0.1:4173')
    expect(seen[0].headers.get('content-type')).toBe('application/json')
  })
})
