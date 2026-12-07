import type { createApiHandler } from './apiHandler.ts'

export interface LoopbackOptions {
  /** The page origin the fetch pretends to come from. */
  origin?: string
}

/**
 * A `fetch` that calls the API handler directly, as the browser would through Vite: relative URLs resolve against
 * the origin, and `Origin`, `Host` and a loopback peer are supplied.
 */
export function createLoopbackFetch(
  handler: ReturnType<typeof createApiHandler>,
  options: LoopbackOptions = {},
): typeof fetch {
  const origin = options.origin ?? 'http://localhost:5173'
  return async (input, init) => {
    const source = new Request(new URL(input instanceof Request ? input.url : String(input), origin), init)
    const headers = new Headers(source.headers)
    headers.set('host', new URL(origin).host)
    headers.set('origin', origin)
    return handler(new Request(source, { headers }), { remoteAddress: '127.0.0.1' })
  }
}
