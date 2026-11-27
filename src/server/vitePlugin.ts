import { realpathSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Connect, Plugin, ResolvedConfig } from 'vite'
import { createApiHandler } from './apiHandler.ts'
import { sessionToken } from './sessionToken.ts'

const LOCAL_HOSTS = new Set<unknown>([undefined, 'localhost', '127.0.0.1', '::1'])

/** Why the API must stay off for this server configuration, or null when it may run. */
export function apiDisabledReason(options: { host: unknown; https: unknown }): string | null {
  if (!LOCAL_HOSTS.has(options.host)) {
    return `the server listens on ${String(options.host)}, not only on this machine; remove --host`
  }
  if (options.https) return 'https is configured; the API supports plain http on localhost only'
  return null
}

const API_PREFIX = '/api/'

const MAX_BODY_BYTES = 64 * 1024 * 1024

async function toRequest(req: IncomingMessage, url: string): Promise<Request> {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) headers.append(name, v)
    else if (value !== undefined) headers.set(name, value)
  }
  if (req.method === 'GET' || req.method === 'HEAD') return new Request(url, { method: req.method, headers })
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    // The handler answers `too_large` for a body this size, so the rest need not be buffered.
    if (size > MAX_BODY_BYTES)
      return new Request(url, { method: req.method, headers, body: Buffer.alloc(MAX_BODY_BYTES + 1) })
    chunks.push(buffer)
  }
  return new Request(url, { method: req.method, headers, body: Buffer.concat(chunks) })
}

async function send(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status
  response.headers.forEach((value, name) => res.setHeader(name, value))
  res.end(Buffer.from(await response.arrayBuffer()))
}

function middleware(
  handle: (req: Request, remoteAddress: string | undefined) => Promise<Response>,
): Connect.NextHandleFunction {
  return (req, res, next) => {
    if (!req.url?.startsWith(API_PREFIX)) {
      next()
      return
    }
    const host = req.headers.host ?? 'localhost'
    toRequest(req, `http://${host}${req.url}`)
      .then((request) => handle(request, req.socket.remoteAddress))
      .then((response) => send(res, response))
      .catch((e: unknown) => {
        console.error('studio: API request failed', e)
        res.statusCode = 500
        res.end()
      })
  }
}

function disabled(reason: string): Connect.NextHandleFunction {
  return (req, res, next) => {
    if (!req.url?.startsWith(API_PREFIX)) {
      next()
      return
    }
    res.statusCode = 503
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: { code: 'api_disabled', message: `The workspace API is off: ${reason}` } }))
  }
}

interface Listening {
  once(event: 'listening', listener: () => void): unknown
  address(): AddressInfo | string | null
}

function printLink(httpServer: Listening | null, config: ResolvedConfig, token: string): void {
  httpServer?.once('listening', () => {
    const address = httpServer.address()
    const port = typeof address === 'object' && address !== null ? address.port : config.server.port
    const workspace = process.env.STUDIO_WORKSPACE
    const query = workspace ? `?workspace=${encodeURIComponent(workspace)}` : ''
    config.logger.info(`  ➜  Studio: http://localhost:${port}/${query}#token=${token}`)
  })
}

/**
 * Mounts the local file API on the Vite dev and preview servers and prints the link that carries the session token.
 * When the server is reachable from other machines, or uses https, the API answers 503 instead.
 */
export function workspaceApiPlugin(): Plugin {
  let config: ResolvedConfig
  const token = sessionToken()

  function mount(
    middlewares: Connect.Server,
    httpServer: Listening | null,
    options: { host: unknown; https: unknown },
  ): void {
    const reason = apiDisabledReason(options)
    if (reason !== null) {
      config.logger.warn(`  The workspace API is off: ${reason}`)
      middlewares.use(disabled(reason))
      return
    }
    const handler = createApiHandler({ studioRoot: realpathSync(config.root), sessionToken: token })
    middlewares.use(middleware((req, remoteAddress) => handler(req, { remoteAddress })))
    printLink(httpServer, config, token)
  }

  return {
    name: 'workflow-studio:workspace-api',
    configResolved(resolved) {
      config = resolved
    },
    configureServer(server) {
      mount(server.middlewares, server.httpServer, { host: config.server.host, https: config.server.https })
    },
    configurePreviewServer(server) {
      mount(server.middlewares, server.httpServer, { host: config.preview.host, https: config.preview.https })
    },
  }
}
