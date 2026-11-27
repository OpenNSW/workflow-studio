import type { Point } from '@/canvas/graph/layout'

/** How many characters of a condition are drawn, and how many the layout reserves room for. */
export const CONDITION_DISPLAY_MAX = 64

export function nodeAccessibleName(n: { type: string; id: string }): string {
  return `${n.type || '(no type)'} ${n.id || '(no id)'}`
}

export function edgeAccessibleName(e: { id: string }): string {
  return `edge ${e.id || '(no id)'}`
}

/** The condition cut to `max` characters, ending in an ellipsis when it was cut. */
export function shortenCondition(condition: string, max = CONDITION_DISPLAY_MAX): string {
  const chars = Array.from(condition)
  return chars.length <= max ? condition : `${chars.slice(0, Math.max(0, max - 1)).join('')}…`
}

/** One-line JSON with `": "` after keys and `", "` between members. */
export function jsonPreview(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(jsonPreview).join(', ')}]`
  if (typeof value === 'object' && value !== null) {
    const members = Object.keys(value).map(
      (key) => `${JSON.stringify(key)}: ${jsonPreview((value as Record<string, unknown>)[key])}`,
    )
    return `{${members.join(', ')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

const round = (n: number): number => Math.round(n * 100) / 100

/** An SVG path through `points` with each corner rounded to at most `radius`. */
export function routePath(points: Point[], radius = 8): string {
  if (points.length === 0) return ''
  const [first, ...rest] = points
  let d = `M${round(first.x)} ${round(first.y)}`
  rest.forEach((p, i) => {
    const prev = points[i]
    const next = points[i + 2]
    if (!next) {
      d += ` L${round(p.x)} ${round(p.y)}`
      return
    }
    const before = Math.hypot(p.x - prev.x, p.y - prev.y)
    const after = Math.hypot(next.x - p.x, next.y - p.y)
    const r = Math.min(radius, before / 2, after / 2)
    if (r <= 0) {
      d += ` L${round(p.x)} ${round(p.y)}`
      return
    }
    const enter = { x: p.x - ((p.x - prev.x) / before) * r, y: p.y - ((p.y - prev.y) / before) * r }
    const leave = { x: p.x + ((next.x - p.x) / after) * r, y: p.y + ((next.y - p.y) / after) * r }
    d += ` L${round(enter.x)} ${round(enter.y)} Q${round(p.x)} ${round(p.y)} ${round(leave.x)} ${round(leave.y)}`
  })
  return d
}
