// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { VIEW_BUDGET, WHOLE_SHARE, findBlocks, overviewCut, visibleCount } from '@/domain/workflowBlocks'

const CORPUS_ROOT = process.env.STUDIO_CORPUS ? resolve(process.env.STUDIO_CORPUS) : null

/**
 * The fewest boxes the overview can show: every outermost block as one box, looking inside a block that holds nearly the
 * whole workflow, which the overview never collapses.
 */
function fewestBoxes(blocks: ReturnType<typeof findBlocks>, nodeCount: number): number {
  const tops: ReturnType<typeof findBlocks> = []
  const pending = blocks.filter((b) => b.parent === null)
  while (pending.length > 0) {
    const b = pending.shift()!
    if (b.members.length >= WHOLE_SHARE * nodeCount) pending.push(...b.children.map((i) => blocks[i]))
    else tops.push(b)
  }
  return nodeCount - tops.reduce((sum, b) => sum + b.members.length, 0) + tops.length
}

describe.skipIf(CORPUS_ROOT === null)('blocks over the full artifacts repository (STUDIO_CORPUS)', () => {
  it('opens every workflow within the budget where its blocks allow it, and small ones fully expanded', async () => {
    const root = CORPUS_ROOT as string
    const files: Record<string, string> = {}
    const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\n')
      .filter(Boolean)
    for (const file of tracked) files[file] = readFileSync(join(root, file), 'utf8')
    const ws = await openWorkspace(createMemoryStore(files))

    const failures: string[] = []
    const report: string[] = []
    let checked = 0
    let slowest = 0
    for (const artifact of ws.bundles.flatMap((b) => b.artifacts)) {
      if (artifact.model?.kind !== 'workflow') continue
      checked++
      const definition = artifact.model.value
      const nodeCount = definition.nodes.length
      const began = performance.now()
      const blocks = findBlocks(definition)
      const cut = overviewCut(blocks, nodeCount)
      slowest = Math.max(slowest, performance.now() - began)
      const shown = visibleCount(blocks, new Set(cut), nodeCount)
      if (nodeCount <= VIEW_BUDGET && cut.length > 0) failures.push(`${artifact.path}: small but collapsed`)
      if (shown > VIEW_BUDGET && shown > fewestBoxes(blocks, nodeCount)) {
        failures.push(`${artifact.path}: ${shown} boxes, blocks allow ${fewestBoxes(blocks, nodeCount)}`)
      }
      if (nodeCount > VIEW_BUDGET) {
        const covered = new Set(blocks.filter((b) => b.parent === null).flatMap((b) => b.members)).size
        report.push(
          `${artifact.path}: ${nodeCount} nodes, ${blocks.length} blocks, ${Math.round((100 * covered) / nodeCount)}% in blocks, ${shown} boxes on open before the canvas size is known (${cut.length} collapsed)`,
        )
      }
    }
    console.info([...report, `slowest findBlocks + overviewCut: ${slowest.toFixed(1)} ms`].join('\n'))
    expect(checked).toBeGreaterThan(0)
    expect(failures).toEqual([])
  }, 300_000)
})
