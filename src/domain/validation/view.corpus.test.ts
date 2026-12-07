// @vitest-environment node
// Opt-in, like the corpus test of the validator: runs when STUDIO_CORPUS points at a checkout of one-trade-artifacts.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { createProblemCache, viewProblems } from '@/domain/validation/view'

const ROOT = process.env.STUDIO_CORPUS ? resolve(process.env.STUDIO_CORPUS) : null

describe.skipIf(ROOT === null)('viewProblems on the real corpus (STUDIO_CORPUS)', () => {
  it('re-checks the largest workflow after an edit in under 50 ms (median of 25 runs)', async () => {
    const root = ROOT as string
    const files: Record<string, string> = {}
    const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\n')
      .filter(Boolean)
    for (const file of tracked) files[file] = readFileSync(join(root, file), 'utf8')
    const ws = await openWorkspace(createMemoryStore(files))
    const artifact = findArtifact(ws, { bundle: 'tnsw', kind: 'workflow', id: 'npqs-export-phytosanitary-reg' })
    if (artifact?.model?.kind !== 'workflow') throw new Error('the workflow is not in the corpus')
    const cache = createProblemCache()
    const pins = new Map<string, 'macro' | 'task'>()
    const base = { pins, scope: [artifact.ref], workflow: artifact.ref, cache }
    // Two warm-ups, then the median of 25 runs, each measured in CPU time so a busy machine doesn't decide the result.
    viewProblems(ws, { ...base, edits: [] })
    viewProblems(ws, { ...base, edits: [{ ref: artifact.ref, value: { ...artifact.model.value, name: 'warm' } }] })
    const times: number[] = []
    for (let i = 0; i < 25; i++) {
      const value = { ...artifact.model.value, name: `edit ${i}` }
      const started = process.cpuUsage()
      viewProblems(ws, { ...base, edits: [{ ref: artifact.ref, value }] })
      const used = process.cpuUsage(started)
      times.push((used.user + used.system) / 1000)
    }
    times.sort((x, y) => x - y)
    expect(times[Math.floor(times.length / 2)]).toBeLessThan(50)
  }, 60_000)
})
