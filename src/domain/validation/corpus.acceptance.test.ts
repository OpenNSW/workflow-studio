// @vitest-environment node
// Acceptance test for #7, unit layer, opt-in: runs when STUDIO_CORPUS points at a checkout of
// OpenNSW/one-trade-artifacts at 8ac83a47 (e.g. STUDIO_CORPUS=../one-trade-artifacts), like #1's corpus test.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { validateArtifacts } from '@/domain/validation/validate'
import { checkedRefs, errorsOf, show } from '@/test/acceptance/validationFixtures'

const CORPUS_ROOT = process.env.STUDIO_CORPUS ? resolve(process.env.STUDIO_CORPUS) : null

describe.skipIf(CORPUS_ROOT === null)('AT-2: the real corpus has no false errors (STUDIO_CORPUS)', () => {
  it('AT-2: every workflow, task template, step template and render config validates with no error', async () => {
    const root = CORPUS_ROOT as string
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
    expect(head.startsWith('8ac83a47'), `STUDIO_CORPUS is at ${head}, not 8ac83a47`).toBe(true)
    const files: Record<string, string> = {}
    const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\n')
      .filter(Boolean)
    for (const file of tracked) files[file] = readFileSync(join(root, file), 'utf8')

    const ws = await openWorkspace(createMemoryStore(files))
    const refs = checkedRefs(ws)
    const count = (kind: string) => refs.filter((r) => r.kind === kind).length
    // The approved design's count of the corpus (Assumption 5).
    expect(count('workflow')).toBe(232)
    expect(count('subtask_template')).toBe(349)

    const problems = validateArtifacts(ws, refs)
    // The approved design lists no error that TNSW really rejects in this corpus.
    expect(errorsOf(problems), show(errorsOf(problems))).toEqual([])

    // Decision (human, 2026-11-27): the corpus has exactly 6 BATCH_SPLITs with no work before their join.
    const empty = problems.filter((p) => p.code === 'empty_batch_split')
    expect(empty.every((p) => p.severity === 'warning')).toBe(true)
    const byPath = new Map<string, number>()
    for (const p of empty) byPath.set(p.path, (byPath.get(p.path) ?? 0) + 1)
    expect(Object.fromEntries(byPath)).toEqual({
      'tnsw/npqs/npqs_workflow.json': 3,
      'tnsw/npqs/test-stages/npqs_visual1_workflow.json': 3,
    })
  }, 120_000)
})
