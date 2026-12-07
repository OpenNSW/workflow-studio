// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'

const CORPUS_ROOT = process.env.STUDIO_CORPUS ? resolve(process.env.STUDIO_CORPUS) : null

describe.skipIf(CORPUS_ROOT === null)('openWorkspace over the full artifacts repository (STUDIO_CORPUS)', () => {
  it('loads every artifact in every bundle without a load error', async () => {
    const root = CORPUS_ROOT as string
    const files: Record<string, string> = {}
    const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\n')
      .filter(Boolean)
    for (const file of tracked) files[file] = readFileSync(join(root, file), 'utf8')

    const ws = await openWorkspace(createMemoryStore(files))
    const errors = ws.bundles.flatMap((b) => [
      ...(b.manifestError ? [`${b.manifestPath}: ${b.manifestError.message}`] : []),
      ...b.artifacts.flatMap((a) => (a.loadError ? [a.loadError.message] : [])),
    ])
    expect(errors).toEqual([])
    // No released file breaks a rule of core's parse step.
    const problems = ws.bundles.flatMap((b) =>
      b.artifacts.flatMap((a) => a.problems.map((p) => `${a.path}: ${p.pointer}`)),
    )
    expect(problems).toEqual([])
    expect(ws.bundles.flatMap((b) => b.artifacts).length).toBeGreaterThan(0)
  }, 120_000)
})
