// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import {
  OVERVIEW_ZOOM,
  fitZoom,
  labelReach,
  layoutWorkflow,
  overviewViewport,
  type NodeBox,
  type Point,
} from '@/canvas/graph/layout'
import { ARRIVAL, JOG, simplify } from '@/canvas/graph/orthogonal'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { VIEW_BUDGET, findBlocks, outermostCollapsed, overviewCut, visibleCount } from '@/domain/workflowBlocks'
import { collapseOf, viewportCut } from '@/canvas/graph/overview'

const CORPUS_ROOT = process.env.STUDIO_CORPUS ? resolve(process.env.STUDIO_CORPUS) : null

function crosses(p: { x: number; y: number }, q: { x: number; y: number }, b: NodeBox): boolean {
  return (
    Math.max(p.x, q.x) > b.x - b.width / 2 + 1 &&
    Math.min(p.x, q.x) < b.x + b.width / 2 - 1 &&
    Math.max(p.y, q.y) > b.y - b.height / 2 + 1 &&
    Math.min(p.y, q.y) < b.y + b.height / 2 - 1
  )
}

async function corpus() {
  const root = CORPUS_ROOT as string
  const files: Record<string, string> = {}
  const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
    .split('\n')
    .filter(Boolean)
  for (const file of tracked) files[file] = readFileSync(join(root, file), 'utf8')
  return openWorkspace(createMemoryStore(files))
}

const length = (a: Point, b: Point): number => Math.abs(b.x - a.x) + Math.abs(b.y - a.y)

describe.skipIf(CORPUS_ROOT === null)('layoutWorkflow over the full artifacts repository (STUDIO_CORPUS)', () => {
  it('routes every edge of every workflow without crossing a node box', async () => {
    const ws = await corpus()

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

  it('routes every drawn edge of every workflow’s overview without crossing a node or a box', async () => {
    const ws = await corpus()
    const failures: string[] = []
    for (const artifact of ws.bundles.flatMap((b) => b.artifacts)) {
      if (artifact.model?.kind !== 'workflow') continue
      const definition = artifact.model.value
      const blocks = findBlocks(definition)
      const outer = outermostCollapsed(blocks, new Set(overviewCut(blocks, definition.nodes.length)))
      if (outer.length === 0) continue
      const graph = buildWorkflowGraph(definition)
      const layout = layoutWorkflow(graph, new Map(), {
        regions: outer.map((b) => ({ split: b.entry, members: b.members, parent: null })),
        collapsed: new Set(outer.map((b) => b.entry)),
      })
      const obstacles: NodeBox[] = [
        ...layout.boxes,
        ...layout.regionBoxes.map((b) => ({ ...b, index: -1, id: `box ${b.split}`, placed: 'auto' as const })),
      ]
      for (const [index, route] of layout.routes) {
        for (const box of obstacles) {
          if (route.points.some((p, i) => i > 0 && crosses(route.points[i - 1], p, box))) {
            failures.push(`${artifact.path}: edge ${index} crosses ${box.id}`)
          }
        }
      }
    }
    expect(failures).toEqual([])
  }, 300_000)

  it('opens every workflow in a 1440×900 window’s canvas (1040×800) within the budget, and reports the large ones', async () => {
    const ws = await corpus()
    const canvas = { width: 1040, height: 800 }
    const report: string[] = []
    const failures: string[] = []
    for (const artifact of ws.bundles.flatMap((b) => b.artifacts)) {
      if (artifact.model?.kind !== 'workflow') continue
      const definition = artifact.model.value
      const blocks = findBlocks(definition)
      const began = performance.now()
      const graph = buildWorkflowGraph(definition)
      const cut = viewportCut(graph, blocks, canvas)
      const took = performance.now() - began
      const shown = visibleCount(blocks, new Set(cut), definition.nodes.length)
      if (
        shown >
        Math.max(
          VIEW_BUDGET,
          visibleCount(blocks, new Set(overviewCut(blocks, definition.nodes.length)), definition.nodes.length),
        )
      ) {
        failures.push(`${artifact.path}: ${shown} boxes`)
      }
      if (definition.nodes.length <= VIEW_BUDGET && cut.length > 0)
        failures.push(`${artifact.path}: small but collapsed`)
      if (cut.length > 0) {
        const layout = layoutWorkflow(graph, new Map(), collapseOf(blocks, new Set(cut)))
        const zoom = overviewViewport(layout, canvas)?.zoom ?? 0
        const whole = fitZoom(layout, canvas) >= OVERVIEW_ZOOM ? 'whole' : 'not whole'
        report.push(
          `${artifact.path}: ${definition.nodes.length} nodes, ${shown} boxes on open (${cut.length} collapsed, ${took.toFixed(0)} ms), opens ${whole} at zoom ${zoom.toFixed(2)}`,
        )
      }
    }
    console.info(report.join('\n'))
    expect(failures).toEqual([])
  }, 300_000)

  it('draws every left-to-right route with no jog and room for its arrowhead', async () => {
    const ws = await corpus()
    const failures: string[] = []
    for (const artifact of ws.bundles.flatMap((b) => b.artifacts)) {
      if (artifact.model?.kind !== 'workflow') continue
      const graph = buildWorkflowGraph(artifact.model.value)
      const layout = layoutWorkflow(graph)
      for (const e of graph.edges) {
        const route = layout.routes.get(e.index)
        if (route === undefined || route.kind !== 'direct') continue
        const p = simplify(route.points)
        if (p.length === 2) continue
        const n = p.length
        if (p[0].y !== p[1].y || p[n - 2].y !== p[n - 1].y)
          failures.push(`${artifact.path}: ${e.id} end not horizontal`)
        if (length(p[n - 2], p[n - 1]) < ARRIVAL) failures.push(`${artifact.path}: ${e.id} arrives too close`)
        for (let k = 0; k + 1 < n; k++) {
          if (length(p[k], p[k + 1]) < JOG) failures.push(`${artifact.path}: ${e.id} jogs at ${k}`)
        }
      }
    }
    expect(failures).toEqual([])
  }, 300_000)

  it('puts no label on a vertical segment or on another label', async () => {
    const ws = await corpus()
    const failures: string[] = []
    for (const artifact of ws.bundles.flatMap((b) => b.artifacts)) {
      if (artifact.model?.kind !== 'workflow') continue
      const graph = buildWorkflowGraph(artifact.model.value)
      const layout = layoutWorkflow(graph)
      const pills: { id: string; minX: number; maxX: number; y: number }[] = []
      for (const e of graph.edges) {
        const route = layout.routes.get(e.index)
        if (route === undefined || (e.condition === null && e.order === null)) continue
        const p = route.points
        const k = p.findIndex(
          (q, i) =>
            i + 1 < p.length && (q.x + p[i + 1].x) / 2 === route.label.x && (q.y + p[i + 1].y) / 2 === route.label.y,
        )
        if (k < 0 || p[k].x === p[k + 1].x) failures.push(`${artifact.path}: ${e.id} label off its own horizontal run`)
        const half = labelReach(e.condition, e.order) ?? 0
        pills.push({ id: e.id, minX: route.label.x - half, maxX: route.label.x + half, y: route.label.y })
      }
      pills.forEach((a, i) =>
        pills.slice(i + 1).forEach((b) => {
          if (a.minX < b.maxX && b.minX < a.maxX && Math.abs(a.y - b.y) < 20) {
            failures.push(`${artifact.path}: ${a.id} and ${b.id} labels overlap`)
          }
        }),
      )
    }
    expect(failures).toEqual([])
  }, 300_000)
})
