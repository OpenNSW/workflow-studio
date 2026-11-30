// @vitest-environment node
// Scans the repository's own src/ tree; no fixture.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BUILTIN_TASK_TYPES } from '@/test/acceptance/pluginFixtures'

const SRC = resolve(import.meta.dirname, '../..')
const BUILTIN_DIR = 'domain/plugins/builtin/'
/**
 * `PAYMENT` in this file is one of core's render projectors (core's projector list: FORM, MARKDOWN, RAW, PAYMENT), not a
 * plugin task type, so the file is not scanned.
 */
const RENDER_VOCABULARY = 'domain/render/vocabulary.ts'

/** Every file under src/, as POSIX paths relative to src/. */
function sourceFiles(): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) walk(full)
      else out.push(relative(SRC, full).split('\\').join('/'))
    }
  }
  walk(SRC)
  return out.sort()
}

/** Test code: `*.test.ts(x)` files and the shared test helpers under src/test/. */
const isTest = (path: string): boolean => /\.test\.tsx?$/.test(path) || path.startsWith('test/')

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A string literal (', " or `) that holds the name as a whole word. */
function literalPattern(name: string): RegExp {
  const n = escape(name)
  return new RegExp(`'[^'\\n]*\\b${n}\\b[^'\\n]*'|"[^"\\n]*\\b${n}\\b[^"\\n]*"|\`[^\`\\n]*\\b${n}\\b[^\`\\n]*\``)
}

describe('AT-N2: no code branches on a plugin name', () => {
  it('AT-N2: the 10 built-in task type names appear as string literals only in the built-in descriptor files', () => {
    const files = sourceFiles()

    // Each built-in descriptor file exists and names its own task type.
    for (const name of BUILTIN_TASK_TYPES) {
      const path = `${BUILTIN_DIR}${name}.json`
      expect(files, path).toContain(path)
      const descriptor = JSON.parse(readFileSync(join(SRC, path), 'utf8')) as { taskType?: unknown }
      expect(descriptor.taskType, path).toBe(name)
    }

    const offenders: string[] = []
    for (const path of files) {
      if (isTest(path)) continue
      if (path.startsWith(BUILTIN_DIR) && path.endsWith('.json')) continue
      if (path === RENDER_VOCABULARY) continue
      if (!/\.(ts|tsx|js|jsx|mjs|cjs|json)$/.test(path)) continue
      const text = readFileSync(join(SRC, path), 'utf8')
      for (const name of BUILTIN_TASK_TYPES) {
        if (literalPattern(name).test(text)) offenders.push(`${path}: ${name}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
