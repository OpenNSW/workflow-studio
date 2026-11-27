// @vitest-environment node
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ResolvedConfig } from 'vite'
import type { ApiErrorBody } from '../shared/wire.ts'
import { sessionToken } from './sessionToken.ts'
import { apiDisabledReason, workspaceApiPlugin } from './vitePlugin.ts'

describe('apiDisabledReason', () => {
  it.each([undefined, 'localhost', '127.0.0.1', '::1'])('allows host %s', (host) => {
    expect(apiDisabledReason({ host, https: undefined })).toBeNull()
  })

  it.each([true, '0.0.0.0', '192.168.1.5', 'example.test'])('turns the API off for host %s', (host) => {
    expect(apiDisabledReason({ host, https: undefined })).toMatch(/--host/)
  })

  it('turns the API off with https', () => {
    expect(apiDisabledReason({ host: undefined, https: { key: 'k' } })).toMatch(/https/)
  })
})

interface Hooks {
  configResolved(config: ResolvedConfig): void
  configureServer(server: unknown): void
}

interface Middleware {
  (req: unknown, res: unknown, next: () => void): void
}

function harness(config: { host?: unknown; https?: unknown; port?: number }) {
  const used: Middleware[] = []
  const logs: string[] = []
  const warnings: string[] = []
  const httpServer = new EventEmitter() as EventEmitter & { address(): AddressInfo | null }
  httpServer.address = () => ({ port: 5555, address: '::1', family: 'IPv6' })
  const plugin = workspaceApiPlugin() as unknown as Hooks
  plugin.configResolved({
    root: tmpdir(),
    server: { host: config.host, https: config.https, port: config.port ?? 5173 },
    preview: { host: config.host, https: config.https },
    logger: { info: (m: string) => logs.push(m), warn: (m: string) => warnings.push(m) },
  } as unknown as ResolvedConfig)
  plugin.configureServer({ middlewares: { use: (m: Middleware) => used.push(m) }, httpServer })
  return { used, logs, warnings, httpServer }
}

describe('workspaceApiPlugin', () => {
  const env = process.env.STUDIO_WORKSPACE
  afterEach(() => {
    if (env === undefined) delete process.env.STUDIO_WORKSPACE
    else process.env.STUDIO_WORKSPACE = env
  })

  it('prints the link with the session token in the fragment once the server listens', () => {
    delete process.env.STUDIO_WORKSPACE
    const { logs, httpServer } = harness({})
    expect(logs).toEqual([])
    httpServer.emit('listening')
    expect(logs).toEqual([`  ➜  Studio: http://localhost:5555/#token=${sessionToken()}`])
  })

  it('puts STUDIO_WORKSPACE in the query, encoded', () => {
    process.env.STUDIO_WORKSPACE = '/Users/me/my artifacts'
    const { logs, httpServer } = harness({})
    httpServer.emit('listening')
    expect(logs[0]).toContain('/?workspace=%2FUsers%2Fme%2Fmy%20artifacts#token=')
  })

  it('does not print a link without an http server', () => {
    const used: Middleware[] = []
    const plugin = workspaceApiPlugin() as unknown as Hooks
    plugin.configResolved({
      root: tmpdir(),
      server: {},
      preview: {},
      logger: { info: vi.fn(), warn: vi.fn() },
    } as unknown as ResolvedConfig)
    expect(() =>
      plugin.configureServer({ middlewares: { use: (m: Middleware) => used.push(m) }, httpServer: null }),
    ).not.toThrow()
    expect(used).toHaveLength(1)
  })

  describe('over a real http server', () => {
    let server: Server | undefined
    let dir: string | undefined
    afterEach(async () => {
      await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()))
      server = undefined
      if (dir) rmSync(dir, { recursive: true, force: true })
    })

    async function serve(config: { host?: unknown; https?: unknown }): Promise<string> {
      const { used } = harness(config)
      server = createServer((req, res) => {
        used[0](req, res, () => {
          res.statusCode = 404
          res.end('next')
        })
      })
      await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))
      return `http://127.0.0.1:${(server?.address() as AddressInfo).port}`
    }

    it('passes other URLs on to the next middleware', async () => {
      const url = await serve({})
      const res = await fetch(`${url}/index.html`)
      expect(await res.text()).toBe('next')
    })

    it('answers API calls through the guard: no token is bad_token, a valid open works', async () => {
      dir = realpathSync(mkdtempSync(join(tmpdir(), 'plugin-')))
      const url = await serve({})
      const denied = await fetch(`${url}/api/workspace/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: url },
        body: JSON.stringify({ path: dir }),
      })
      expect(denied.status).toBe(403)
      expect(await denied.json()).toMatchObject({ error: { code: 'bad_token' } })

      const allowed = await fetch(`${url}/api/workspace/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: url, 'X-Studio-Token': sessionToken() },
        body: JSON.stringify({ path: dir }),
      })
      expect(allowed.status).toBe(400)
      const body = (await allowed.json()) as ApiErrorBody
      expect(['no_bundles', 'root_not_allowed']).toContain(body.error.code)
    })

    it('answers 503 api_disabled when the host is not local', async () => {
      const url = await serve({ host: '0.0.0.0' })
      const res = await fetch(`${url}/api/fs/read`, { method: 'POST', body: '{}' })
      expect(res.status).toBe(503)
      expect(await res.json()).toMatchObject({ error: { code: 'api_disabled' } })
      expect(await (await fetch(`${url}/other`)).text()).toBe('next')
    })
  })
})
