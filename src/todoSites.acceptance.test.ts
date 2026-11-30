// Acceptance tests for #21b: the to-do sites left for #21 are settled (TODO-1, and the TaskPanelSlot workaround carried from #6's
// debt review). They read the source tree under src/, as a grep would.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(import.meta.dirname)
// Built in two parts so this file doesn't match itself.
const MARKER = 'TODO' + '(#21)'

function sourceFiles(dir: string = SRC): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full))
    else if (/\.(ts|tsx|css)$/.test(entry)) out.push(full)
  }
  return out
}

describe('TODO-1: the per-edit reference index', () => {
  it('TODO-1: no to-do marker for #21 is left anywhere under src/', () => {
    const left = sourceFiles()
      .filter((f) => readFileSync(f, 'utf8').includes(MARKER))
      .map((f) => relative(SRC, f))
    expect(left).toEqual([])
  })

  it('TODO-1: WorkflowEditor states the measured time of a full buildReferenceIndex rebuild, in ms', () => {
    const text = readFileSync(join(SRC, 'canvas/WorkflowEditor.tsx'), 'utf8')
    const comments = [...text.matchAll(/\/\/[^\n]*|\/\*[^]*?\*\//g)].map((m) => m[0])
    expect(
      comments.some((c) => /\d+(\.\d+)?\s*ms\b/.test(c)),
      'a comment in WorkflowEditor.tsx gives a time in ms',
    ).toBe(true)
    expect(text).toContain('buildReferenceIndex')
  })
})

describe('Carried (#6 debt review): TaskPanelSlot is gone', () => {
  it('Carried: no TaskPanelSlot DOM-moving workaround is left under src/', () => {
    const left = sourceFiles()
      .filter((f) => f !== join(SRC, 'todoSites.acceptance.test.ts'))
      .filter((f) => readFileSync(f, 'utf8').includes('TaskPanelSlot'))
      .map((f) => relative(SRC, f))
    expect(left).toEqual([])
  })
})
