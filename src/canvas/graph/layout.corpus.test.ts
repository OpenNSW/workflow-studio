// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { layoutWorkflow, type NodeBox } from '@/canvas/graph/layout'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'

const CORPUS_ROOT = process.env.STUDIO_CORPUS ? resolve(process.env.STUDIO_CORPUS) : null

function crosses(p: { x: number; y: number }, q: { x: number; y: number }, b: NodeBox): boolean {
  return (
    Math.max(p.x, q.x) > b.x - b.width / 2 + 1 &&
    Math.min(p.x, q.x) < b.x + b.width / 2 - 1 &&
    Math.max(p.y, q.y) > b.y - b.height / 2 + 1 &&
    Math.min(p.y, q.y) < b.y + b.height / 2 - 1
  )
}

describe.skipIf(CORPUS_ROOT === null)('layoutWorkflow over the full artifacts repository (STUDIO_CORPUS)', () => {
  it('routes every edge of every workflow without crossing a node box', async () => {
    const root = CORPUS_ROOT as string
    const files: Record<string, string> = {}
    const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\n')
      .filter(Boolean)
    for (const file of tracked) files[file] = readFileSync(join(root, file), 'utf8')
    const ws = await openWorkspace(createMemoryStore(files))

    const failures: string[] = []
    let checked = 0
    for (const artifact of ws.bundles.flatMap((b) => b.artifacts)) {
      if (artifact.model?.kind !== 'workflow') continue
      checked++
      const graph = buildWorkflowGraph(artifact.model.value)
      const layout = layoutWorkflow(graph)
      for (const e of graph.edges) {
        const points = layout.routes.get(e.index)?.points ?? []
        if (points.length < 2) failures.push(`${artifact.path}: ${e.id} has no route`)
        for (const box of layout.boxes) {
          if (points.some((p, i) => i > 0 && crosses(points[i - 1], p, box))) {
            failures.push(`${artifact.path}: ${e.id} crosses ${box.id}`)
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0)
    expect(failures).toEqual([])
  }, 300_000)
})
