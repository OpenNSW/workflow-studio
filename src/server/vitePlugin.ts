import { realpathSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Connect, Plugin, ResolvedConfig } from 'vite'
import { createApiHandler, MAX_BODY_BYTES } from './apiHandler.ts'
import { ApiError } from './errors.ts'
import { checkRequest } from './requestGuard.ts'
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

/** A refusal that leaves the body unread closes the connection; `close` false keeps it for a body that is drained. */
function jsonResponse(status: number, error: ApiError, close = true): Response {
  return new Response(JSON.stringify(error.toBody()), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...(close ? { Connection: 'close' } : {}),
    },
  })
}

function headersOf(req: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) headers.append(name, v)
    else if (value !== undefined) headers.set(name, value)
  }
  return headers
}

/**
 * Buffers the body up to the cap. A body over the cap is read to its end and dropped, so memory stays bounded and the
 * client has finished sending when the 413 goes out; the result is then null. An announced length over the cap is
 * answered at once, and the stream is left to drain.
 */
function readBody(req: IncomingMessage): Promise<Buffer<ArrayBuffer> | null> {
  if (Number(req.headers['content-length'] ?? '0') > MAX_BODY_BYTES) {
    req.resume()
    return Promise.resolve(null)
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= MAX_BODY_BYTES) chunks.push(chunk)
      else chunks.length = 0
    })
    req.on('end', () => resolve(size > MAX_BODY_BYTES ? null : Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

async function send(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status
  response.headers.forEach((value, name) => res.setHeader(name, value))
  res.end(Buffer.from(await response.arrayBuffer()))
}

/**
 * The guard runs on the headers alone, so a refused request is answered without reading its body. Only a request that
 * passes has its body buffered, up to MAX_BODY_BYTES.
 */
function middleware(
  handle: (req: Request, remoteAddress: string | undefined) => Promise<Response>,
  sessionToken: string,
): Connect.NextHandleFunction {
  return (req, res, next) => {
    if (!req.url?.startsWith(API_PREFIX)) {
      next()
      return
    }
    const url = `http://${req.headers.host ?? 'localhost'}${req.url}`
    const remoteAddress = req.socket.remoteAddress
    const headers = headersOf(req)
    const run = async (): Promise<Response> => {
      const refused = checkRequest(new Request(url, { method: req.method, headers }), { remoteAddress }, sessionToken)
      if (refused) return jsonResponse(refused.status, new ApiError(refused.code, refused.message))
      const body = await readBody(req)
      if (body === null) return jsonResponse(413, new ApiError('too_large', 'the request body is too large'), false)
      return handle(new Request(url, { method: req.method, headers, body }), remoteAddress)
    }
    run()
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
    middlewares.use(middleware((req, remoteAddress) => handler(req, { remoteAddress }), token))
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
