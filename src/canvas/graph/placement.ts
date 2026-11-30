import type { Centre } from '@/domain/workflowEdit/state'
import { nodeSize, type NodeBox, type WorkflowLayout } from '@/canvas/graph/layout'
import type { NodeKind } from '@/canvas/graph/workflowGraph'

/** The least space left between a placed node and every other node, so the router always has a way through. */
export const MIN_GAP = 12

const RIGHT_OF_NEAR = 80
const SHIFT_GAP = 40

/** The centre of the first box with each id; nodes with no id have no position to keep. */
export function centresOf(layout: WorkflowLayout): Map<string, Centre> {
  const out = new Map<string, Centre>()
  for (const box of layout.boxes) {
    if (box.id !== '' && !out.has(box.id)) out.set(box.id, { x: box.x, y: box.y })
  }
  return out
}

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** True when the rectangles are closer than `MIN_GAP` on both axes. */
function crowds(a: Rect, b: Rect): boolean {
  return (
    Math.abs(a.x - b.x) * 2 < a.width + b.width + MIN_GAP * 2 &&
    Math.abs(a.y - b.y) * 2 < a.height + b.height + MIN_GAP * 2
  )
}

/**
 * Where a new node of `kind` goes: right of `near` when there is room, else right of everything drawn at the top row.
 * While the node would crowd another node or a stand-in for a missing node, it moves down past it.
 */
export function freeSpot(layout: WorkflowLayout, kind: NodeKind, near: NodeBox | null): Centre {
  const size = nodeSize(kind)
  const start: Centre =
    near !== null
      ? { x: near.x + near.width / 2 + RIGHT_OF_NEAR + size.width / 2, y: near.y }
      : layout.boxes.length === 0
        ? { x: 100, y: 100 }
        : { x: layout.bounds.maxX + RIGHT_OF_NEAR + size.width / 2, y: layout.bounds.minY + size.height / 2 }
  const at = { x: Math.round(start.x), y: Math.round(start.y) }
  const occupied: Rect[] = [...layout.boxes, ...layout.ghosts]
  for (let attempt = 0; attempt <= occupied.length; attempt++) {
    const hit = occupied.find((b) => crowds({ ...at, ...size }, b))
    if (hit === undefined) break
    at.y = Math.round(hit.y + hit.height / 2 + SHIFT_GAP + size.height / 2)
  }
  return at
}

/**
 * `centre` when a box of `kind` there keeps `MIN_GAP` from every box but the one at `exceptIndex`; otherwise the nearest
 * centre that does, found by pushing the box out of each box it crowds.
 */
export function snapAway(layout: WorkflowLayout, kind: NodeKind, exceptIndex: number | null, centre: Centre): Centre {
  const size = nodeSize(kind)
  const others: Rect[] = [...layout.boxes.filter((b) => b.index !== exceptIndex), ...layout.ghosts]
  const at = { x: Math.round(centre.x), y: Math.round(centre.y) }
  if (!others.some((b) => crowds({ ...at, ...size }, b))) return at
  const candidates: Centre[] = others.flatMap((b) => [
    { x: Math.round(b.x + b.width / 2 + MIN_GAP + size.width / 2), y: at.y },
    { x: Math.round(b.x - b.width / 2 - MIN_GAP - size.width / 2), y: at.y },
    { x: at.x, y: Math.round(b.y + b.height / 2 + MIN_GAP + size.height / 2) },
    { x: at.x, y: Math.round(b.y - b.height / 2 - MIN_GAP - size.height / 2) },
  ])
  const distance = (c: Centre) => Math.hypot(c.x - at.x, c.y - at.y)
  const clear = candidates
    .filter((c) => !others.some((b) => crowds({ ...c, ...size }, b)))
    .sort((a, b) => distance(a) - distance(b))
  return clear[0] ?? freeSpot({ ...layout, boxes: layout.boxes.filter((b) => b.index !== exceptIndex) }, kind, null)
}
