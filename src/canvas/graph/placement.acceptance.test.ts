// @vitest-environment node
// Acceptance tests for #5 (edit workflows), unit layer: filling positions at open, the dagre skip, and where new nodes
// go. Fixture: test/fixtures/acceptance/workspace-tnsw-macros (see SOURCES.md there), over a memory store.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as dagre from '@dagrejs/dagre'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import { buildWorkflowGraph, type NodeKind } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow, nodeSize, type NodeBox, type WorkflowLayout } from '@/canvas/graph/layout'
import { centresOf, freeSpot } from '@/canvas/graph/placement'
import { fillPositions } from '@/domain/workflowEdit/state'

vi.mock('@dagrejs/dagre', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dagrejs/dagre')>()
  return { ...actual, layout: vi.fn(actual.layout) }
})

/** The spacing #2's router needs between boxes (spec Decisions, "minimum drop spacing"). */
const MIN_GAP = 12

async function definitionOf(id: string): Promise<WorkflowDefinition> {
  const ws = await openWorkspace(createMemoryStore(fixtureFiles('workspace-tnsw-macros')))
  const a = findArtifact(ws, { bundle: 'tnsw', kind: 'workflow', id })
  if (a?.model?.kind !== 'workflow') throw new Error(`${id} is not a loaded workflow`)
  return a.model.value
}

const geometry = (l: WorkflowLayout) =>
  l.boxes.map(({ index, id, x, y, width, height }) => ({ index, id, x, y, width, height }))

/** True when the two boxes are at least `gap` apart on one axis. */
function apart(a: { x: number; y: number; width: number; height: number }, b: NodeBox, gap: number): boolean {
  return (
    a.x + a.width / 2 + gap <= b.x - b.width / 2 ||
    b.x + b.width / 2 + gap <= a.x - a.width / 2 ||
    a.y + a.height / 2 + gap <= b.y - b.height / 2 ||
    b.y + b.height / 2 + gap <= a.y - a.height / 2
  )
}

beforeEach(() => {
  vi.mocked(dagre.layout).mockClear()
})

describe('AT-D1: filled positions draw exactly what the automatic layout draws', () => {
  for (const id of ['npqs-export-phytosanitary-reg', 'sltb-blendsheet-approval']) {
    it(`AT-D1: ${id}: same boxes and routes with every centre stored, and dagre isn’t run`, async () => {
      const graph = buildWorkflowGraph(await definitionOf(id))
      const auto = layoutWorkflow(graph, new Map())
      expect(vi.mocked(dagre.layout)).toHaveBeenCalled()

      const centres = centresOf(auto)
      expect(centres.size).toBe(new Set(auto.boxes.map((b) => b.id)).size)
      for (const b of auto.boxes) {
        if (b.id !== '' && auto.boxes.find((x) => x.id === b.id) === b)
          expect(centres.get(b.id)).toEqual({ x: b.x, y: b.y })
      }
      const filled = fillPositions(new Map(), centres)

      vi.mocked(dagre.layout).mockClear()
      const stored = layoutWorkflow(graph, filled)
      expect(vi.mocked(dagre.layout)).not.toHaveBeenCalled()
      expect(geometry(stored)).toEqual(geometry(auto))
      expect([...stored.routes.entries()]).toEqual([...auto.routes.entries()])
      expect(stored.bounds).toEqual(auto.bounds)
    })
  }
})

describe('Decision: minimum drop spacing', () => {
  it(`Decision: freeSpot places a new node at least ${MIN_GAP} px from every box`, async () => {
    const graph = buildWorkflowGraph(await definitionOf('npqs-export-phytosanitary-reg'))
    const layout = layoutWorkflow(graph, new Map())
    const kinds: NodeKind[] = ['TASK', 'GATEWAY', 'START', 'END']
    for (const kind of kinds) {
      for (const near of [null, ...layout.boxes.slice(0, 12)]) {
        const c = freeSpot(layout, kind, near)
        const box = { ...c, ...nodeSize(kind) }
        for (const b of layout.boxes) {
          expect(apart(box, b, MIN_GAP), `${kind} near ${near?.id ?? 'none'} vs ${b.id}`).toBe(true)
        }
      }
    }
  })

  it('Decision: freeSpot puts a node right of `near` when there is room', async () => {
    const graph = buildWorkflowGraph(await definitionOf('trade-export'))
    const layout = layoutWorkflow(graph, new Map())
    const near = layout.boxes[layout.boxes.length - 1]
    const c = freeSpot(layout, 'TASK', near)
    expect(c.x - nodeSize('TASK').width / 2).toBeGreaterThanOrEqual(near.x + near.width / 2 + MIN_GAP)
  })
})
