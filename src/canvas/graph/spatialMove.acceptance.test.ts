// Acceptance tests for #21b, unit layer: spatial arrow keys on the canvas (F2a), through `spatialMove` and
// `canvasKeyAction`.
// Fixtures: test/fixtures/acceptance/workspace-npqs and workspace-tnsw-workflows (see SOURCES.md in each); the isolated
// node and the dangling edge use small definitions written here.
import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildWorkflowGraph, type WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow, type WorkflowLayout } from '@/canvas/graph/layout'
import { canvasKeyAction, focusOrder, spatialMove, type Chosen, type Direction } from '@/canvas/graph/selection'
import { editKeyAction } from '@/canvas/graph/editKeys'
import { loadFixture, workflowDefinition } from '@/test/acceptance/canvasApp'

interface Drawn {
  graph: WorkflowGraph
  layout: WorkflowLayout
  order: Chosen[]
}

function draw(definition: WorkflowDefinition): Drawn {
  const graph = buildWorkflowGraph(definition)
  const layout = layoutWorkflow(graph)
  return { graph, layout, order: focusOrder(graph, layout) }
}

function nodeOf(d: Drawn, id: string): Chosen {
  const n = d.graph.nodes.find((g) => g.id === id)
  expect(n, `node ${id}`).toBeDefined()
  return { element: 'node', index: n!.index, id }
}

function edgeOf(d: Drawn, id: string): Chosen {
  const found = d.order.find((o) => o.element === 'edge' && o.id === id)
  expect(found, `edge ${id} in focusOrder`).toBeDefined()
  return found!
}

const definition = (nodes: [string, string][], edges: [string, string, string][]): WorkflowDefinition =>
  ({
    id: 'spatial-test',
    nodes: nodes.map(([id, type]) => ({ id, type })),
    edges: edges.map(([id, source_id, target_id]) => ({ id, source_id, target_id })),
  }) as unknown as WorkflowDefinition

const key = (k: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

describe('F2a (unit): canvasKeyAction maps arrows to directions', () => {
  it('F2a: arrows are directions, Shift+→/← are edge moves, and Alt/Ctrl/Meta+arrow stay none', () => {
    expect(canvasKeyAction(key('ArrowRight'))).toBe('right')
    expect(canvasKeyAction(key('ArrowLeft'))).toBe('left')
    expect(canvasKeyAction(key('ArrowUp'))).toBe('up')
    expect(canvasKeyAction(key('ArrowDown'))).toBe('down')
    expect(canvasKeyAction(key('ArrowRight', { shiftKey: true }))).toBe('edge-out')
    expect(canvasKeyAction(key('ArrowLeft', { shiftKey: true }))).toBe('edge-in')
    expect(canvasKeyAction(key('Home'))).toBe('first')
    expect(canvasKeyAction(key('End'))).toBe('last')
    for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown']) {
      expect(canvasKeyAction(key(k, { altKey: true, shiftKey: true })), `Alt+Shift+${k}`).toBeNull()
      expect(canvasKeyAction(key(k, { altKey: true })), `Alt+${k}`).toBeNull()
      expect(canvasKeyAction(key(k, { ctrlKey: true, shiftKey: true })), `Ctrl+Shift+${k}`).toBeNull()
      expect(canvasKeyAction(key(k, { metaKey: true })), `Meta+${k}`).toBeNull()
    }
    // Alt+Shift+arrow is still #5's big move.
    expect(editKeyAction(key('ArrowRight', { altKey: true, shiftKey: true }))).toEqual({ kind: 'move', dx: 50, dy: 0 })
  })
})

describe('F2a (unit): spatialMove', () => {
  it('F2a: on npqs_visual_sample_draw, → and ← walk the edges, Shift+→/← pick them, and an edge goes to its ends', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const d = draw(workflowDefinition(workspace, 'npqs', 'npqs_visual_sample_draw'))
    const start = nodeOf(d, 'start')
    const review = nodeOf(d, 'review_application')
    const move = (from: Chosen, dir: Direction | 'edge-out' | 'edge-in') =>
      spatialMove(d.graph, d.layout, d.order, from, dir)

    expect(move(start, 'right')).toEqual(review)
    expect(move(review, 'left')).toEqual(start)
    expect(move(start, 'edge-out')).toEqual(edgeOf(d, 'e1'))
    expect(move(review, 'edge-in')).toEqual(edgeOf(d, 'e1'))
    expect(move(review, 'edge-out')).toEqual(edgeOf(d, 'e2'))
    expect(move(edgeOf(d, 'e1'), 'right')).toEqual(review)
    expect(move(edgeOf(d, 'e1'), 'left')).toEqual(start)
    // No wrap-around: nothing is left of START along an in-edge, and the nearest-node fallback has nothing to its left.
    expect(move(start, 'left')).toBeNull()
  })

  it('F2a: on tnsw/npqs/18-certificate_status, → on gw_action goes to a node to its right, not back to refresh', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-workflows')
    const d = draw(workflowDefinition(workspace, 'tnsw', 'npqs-certificate-status'))
    const gw = nodeOf(d, 'gw_action')
    const to = spatialMove(d.graph, d.layout, d.order, gw, 'right')
    expect(to).not.toBeNull()
    expect(to!.element).toBe('node')
    expect(to!.id).not.toBe('refresh')
    expect(to).toEqual(nodeOf(d, 'end'))
    expect(d.layout.byIndex.get(to!.index)!.x).toBeGreaterThan(d.layout.byIndex.get(gw.index)!.x)
    // Shift+→ still takes the first out-edge in the list, which is the back edge to refresh.
    expect(spatialMove(d.graph, d.layout, d.order, gw, 'edge-out')).toEqual(edgeOf(d, 'e4'))
  }, 30_000)

  it('F2a: a node with no edges falls back to a drawn node in that half-plane, or stays when there is none', () => {
    const d = draw(
      definition(
        [
          ['start', 'START'],
          ['a', 'TASK'],
          ['b', 'TASK'],
          ['end', 'END'],
          ['lonely', 'TASK'],
        ],
        [
          ['e1', 'start', 'a'],
          ['e2', 'a', 'b'],
          ['e3', 'b', 'end'],
        ],
      ),
    )
    const lonely = nodeOf(d, 'lonely')
    const here = d.layout.byIndex.get(lonely.index)!
    const others = d.layout.boxes.filter((b) => b.index !== lonely.index)
    const inHalf: Record<Direction, (b: { x: number; y: number }) => boolean> = {
      right: (b) => b.x > here.x,
      left: (b) => b.x < here.x,
      down: (b) => b.y > here.y,
      up: (b) => b.y < here.y,
    }
    let moved = 0
    for (const dir of ['right', 'left', 'up', 'down'] as const) {
      const candidates = others.filter(inHalf[dir])
      const to = spatialMove(d.graph, d.layout, d.order, lonely, dir)
      if (candidates.length === 0) {
        expect(to, dir).toBeNull()
        continue
      }
      moved++
      expect(to, dir).not.toBeNull()
      expect(to!.element, dir).toBe('node')
      expect(inHalf[dir](d.layout.byIndex.get(to!.index)!), dir).toBe(true)
      const distance = (b: { x: number; y: number }) => Math.hypot(b.x - here.x, b.y - here.y)
      const nearest = Math.min(...candidates.map(distance))
      expect(distance(d.layout.byIndex.get(to!.index)!), `${dir}: the nearest in that half-plane`).toBe(nearest)
    }
    expect(moved, 'at least one direction has a drawn node').toBeGreaterThan(0)
  })

  it('F2a: an edge that is in focusOrder but not in graph.edges (a dangling edge) is reached', () => {
    const d = draw(
      definition(
        [
          ['start', 'START'],
          ['a', 'TASK'],
        ],
        [
          ['e1', 'start', 'a'],
          ['e2', 'a', 'missing'],
        ],
      ),
    )
    expect(d.graph.edges.map((e) => e.id)).not.toContain('e2')
    const dangling = edgeOf(d, 'e2')
    expect(spatialMove(d.graph, d.layout, d.order, nodeOf(d, 'a'), 'edge-out')).toEqual(dangling)
    expect(spatialMove(d.graph, d.layout, d.order, dangling, 'left')).toEqual(nodeOf(d, 'a'))
  })
})
