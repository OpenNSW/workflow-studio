import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import * as prettier from 'prettier/standalone'
import * as babel from 'prettier/plugins/babel'
import * as estree from 'prettier/plugins/estree'

const REPO_ROOT = resolve(import.meta.dirname, '../../..')

/** Reads a fixture directory into the `Record<path, text>` that `createMemoryStore` takes. */
export function fixtureFiles(name = 'workspace-npqs'): Record<string, string> {
  const root = join(REPO_ROOT, 'test/fixtures/acceptance', name)
  const out: Record<string, string> = {}
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) walk(full)
      else if (entry !== 'SOURCES.md') out[relative(root, full).split('\\').join('/')] = readFileSync(full, 'utf8')
    }
  }
  walk(root)
  return out
}

/** The studio's own `.prettierrc`, as the options AT-13 names. */
export function studioPrettierOptions(): Record<string, unknown> {
  return JSON.parse(readFileSync(join(REPO_ROOT, '.prettierrc'), 'utf8')) as Record<string, unknown>
}

/** Prettier 3 as the studio loads it in the browser: standalone + babel + estree. */
export function prettierJson(text: string, extra: Record<string, unknown> = {}): Promise<string> {
  return prettier.format(text, {
    ...studioPrettierOptions(),
    parser: 'json',
    plugins: [babel, estree],
    printWidth: 120,
    ...extra,
  })
}

export const WF = 'npqs/npqs_visual_sample_draw/workflow.json'
export const MANIFEST = 'npqs/manifest.json'

/** Number of lines that differ at the same index; throws when the line counts differ. */
export function changedLines(before: string, after: string): number {
  const a = before.split('\n')
  const b = after.split('\n')
  if (a.length !== b.length) throw new Error(`line count changed: ${a.length} -> ${b.length}`)
  return a.filter((line, i) => line !== b[i]).length
}
