// Fixture: test/fixtures/acceptance/workspace-tnsw-macros (see SOURCES.md there). The three macros are laid out by the
// real layout with no layout file. A label's pill is the box the layout reserves for it: as wide as its condition (at
// most 64 characters of 7 px, plus 14 px) plus 28 px each side for an order badge, and 20 px high.
import { describe, expect, it } from 'vitest'
import { buildWorkflowGraph, type GraphEdge } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow, type Point, type WorkflowLayout } from '@/canvas/graph/layout'
import { loadFixture, workflowDefinition } from '@/test/acceptance/canvasApp'

const MACROS = ['npqs-export-phytosanitary-reg', 'trade-export', 'sltb-blendsheet-approval'] as const
// trade-export has no conditional edges, so it has no label pills; the other two have many.
const UNLABELLED: ReadonlySet<string> = new Set(['trade-export'])

interface Rect {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

const LABEL_HEIGHT = 20

function reach(e: GraphEdge): number | null {
  if (e.condition === null && e.order === null) return null
  const pill = e.condition === null ? 0 : Math.min(64, Array.from(e.condition).length) * 7 + 14
  return pill / 2 + (e.order === null ? 0 : 28)
}

const rectAt = (p: Point, half: number): Rect => ({
  minX: p.x - half,
  maxX: p.x + half,
  minY: p.y - LABEL_HEIGHT / 2,
  maxY: p.y + LABEL_HEIGHT / 2,
})

/** Interiors overlap (touching edges don't count). */
const hits = (a: Rect, b: Rect): boolean => a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY

function nodeRects(layout: WorkflowLayout): Rect[] {
  return layout.boxes.map((b) => ({
    minX: b.x - b.width / 2,
    maxX: b.x + b.width / 2,
    minY: b.y - b.height / 2,
    maxY: b.y + b.height / 2,
  }))
}

/** The candidates the design names: the midpoint of each segment of the route. */
function candidates(points: Point[]): Point[] {
  const out: Point[] = []
  for (let i = 0; i + 1 < points.length; i++)
    out.push({ x: (points[i].x + points[i + 1].x) / 2, y: (points[i].y + points[i + 1].y) / 2 })
  return out
}

interface Pill {
  edge: GraphEdge
  half: number
  at: Rect
  options: Point[]
}

async function pillsOf(id: string): Promise<{ pills: Pill[]; nodes: Rect[] }> {
  const { workspace } = await loadFixture('workspace-tnsw-macros')
  const graph = buildWorkflowGraph(workflowDefinition(workspace, 'tnsw', id))
  const layout = layoutWorkflow(graph)
  const pills: Pill[] = []
  for (const edge of graph.edges) {
    const half = reach(edge)
    const route = layout.routes.get(edge.index)
    if (half === null || route === undefined) continue
    pills.push({ edge, half, at: rectAt(route.label, half), options: candidates(route.points) })
  }
  return { pills, nodes: nodeRects(layout) }
}

describe('Carried: condition labels are placed clear of nodes and other labels', () => {
  for (const id of MACROS) {
    it(`Carried: on ${id}, every label sits at a segment midpoint of its own route`, async () => {
      const { workspace } = await loadFixture('workspace-tnsw-macros')
      const graph = buildWorkflowGraph(workflowDefinition(workspace, 'tnsw', id))
      const layout = layoutWorkflow(graph)
      for (const edge of graph.edges) {
        const route = layout.routes.get(edge.index)
        if (route === undefined) continue
        const near = candidates(route.points).some(
          (c) => Math.abs(c.x - route.label.x) < 0.5 && Math.abs(c.y - route.label.y) < 0.5,
        )
        expect(near, `edge ${edge.id}'s label is on its route`).toBe(true)
      }
    })

    it(`Carried: on ${id}, no label pill covers a node box when its route has a free candidate`, async () => {
      const { pills, nodes } = await pillsOf(id)
      if (UNLABELLED.has(id)) expect(pills).toEqual([])
      else expect(pills.length).toBeGreaterThan(0)
      const covered = pills
        .filter((p) => nodes.some((n) => hits(p.at, n)))
        .filter((p) => p.options.some((c) => !nodes.some((n) => hits(rectAt(c, p.half), n))))
        .map((p) => p.edge.id)
      expect(covered).toEqual([])
    })

    it(`Carried: on ${id}, no two label pills overlap when one of them had a free candidate`, async () => {
      const { pills, nodes } = await pillsOf(id)
      const clashes: string[] = []
      pills.forEach((a, i) => {
        pills.slice(i + 1).forEach((b) => {
          if (!hits(a.at, b.at)) return
          const others = (self: Pill) => pills.filter((p) => p !== self).map((p) => p.at)
          const freeFor = (p: Pill) =>
            p.options.some((c) => {
              const r = rectAt(c, p.half)
              return !nodes.some((n) => hits(r, n)) && !others(p).some((o) => hits(r, o))
            })
          if (freeFor(a) || freeFor(b)) clashes.push(`${a.edge.id} / ${b.edge.id}`)
        })
      })
      expect(clashes).toEqual([])
    })
  }
})
