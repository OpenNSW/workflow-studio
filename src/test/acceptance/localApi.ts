// Helpers for #11's acceptance tests over the real local file API and temp directories.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { createApiHandler } from '@/server/apiHandler'
import { createLoopbackFetch } from '@/server/testing'
import { createStudioClient, type StudioClient } from '@/client/studioClient'
import { fixtureFiles } from './fixtureFiles'

/** The studio repo itself; the root policy refuses it as a workspace. */
export const STUDIO_ROOT = realpathSync(resolve(import.meta.dirname, '../../..'))

export const TOKEN = 'acceptance-test-session-token-0123456789abcdefghij'

/**
 * A fresh temp directory, realpathed (macOS's tmpdir is a symlink to /private/var), used as `homeDir` so the root walk
 * stays inside it. Workspaces and "outside" files are created under it.
 */
export function makeTempHome(): { home: string; cleanup: () => void } {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'ws-acceptance-')))
  return { home, cleanup: () => rmSync(home, { recursive: true, force: true }) }
}

/** Writes `files` (workspace-relative path → text) under `dir`. */
export function writeFiles(dir: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    const full = join(dir, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, text)
  }
}

/** Copies the npqs fixture workspace (test/fixtures/acceptance/workspace-npqs) to `<home>/<name>`. */
export function copyFixtureWorkspace(home: string, name = 'ws'): { root: string; files: Record<string, string> } {
  const root = join(home, name)
  mkdirSync(root)
  const files = fixtureFiles()
  writeFiles(root, files)
  return { root, files }
}

/** Every file under `dir`, dot entries included, as sorted POSIX relative paths. */
export function listFiles(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name)
      if (entry.isDirectory()) walk(full)
      else out.push(relative(dir, full).split('\\').join('/'))
    }
  }
  walk(dir)
  return out.sort()
}

export function readText(path: string): string {
  return readFileSync(path, 'utf8')
}

export function etagOfText(text: string): string {
  return '"sha256:' + createHash('sha256').update(text, 'utf8').digest('hex') + '"'
}

export interface Api {
  handler: ReturnType<typeof createApiHandler>
  /** Loopback fetch that sends the valid session token. */
  fetch: typeof fetch
  /** Loopback fetch with the given token (null: no token header). */
  fetchWithToken(token: string | null): typeof fetch
  /** A studio client over `fetch` that records every response body in `bodies`. */
  client: StudioClient
  bodies: string[]
}

/** The real local API handler over the real file system, with `home` as the home directory. */
export function startApi(home: string): Api {
  const handler = createApiHandler({ studioRoot: STUDIO_ROOT, sessionToken: TOKEN, homeDir: home })
  const bodies: string[] = []
  const recording =
    (inner: typeof fetch): typeof fetch =>
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await inner(input, init)
      bodies.push(await res.clone().text())
      return res
    }
  const fetchWithToken = (token: string | null) => recording(createLoopbackFetch(handler, { token }))
  const authed = fetchWithToken(TOKEN)
  return {
    handler,
    fetch: authed,
    fetchWithToken,
    client: createStudioClient({ token: TOKEN, fetchFn: authed }),
    bodies,
  }
}

/** POSTs a JSON body to an API route the way the browser client does. */
export async function post(
  fetchFn: typeof fetch,
  route: string,
  body: unknown,
): Promise<{ status: number; json: unknown; text: string }> {
  const res = await fetchFn(route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: res.status, json, text }
}
