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

/** The longest edge label the canvas draws. */
export const CONDITION_SUMMARY_MAX = 32

/** Splits at `&&` and `||` outside quotes, keeping the operators between the parts. */
function splitLogical(condition: string): string[] {
  const parts: string[] = []
  let quote: string | null = null
  let current = ''
  for (let i = 0; i < condition.length; i++) {
    const c = condition[i]
    if (quote !== null) {
      if (c === quote) quote = null
    } else if (c === "'" || c === '"') {
      quote = c
    } else if ((c === '&' || c === '|') && condition[i + 1] === c) {
      parts.push(current.trim(), c === '&' ? ' · ' : ' or ')
      current = ''
      i++
      continue
    }
    current += c
  }
  parts.push(current.trim())
  return parts
}

const literal = (v: string): string => v.trim().replace(/^(['"])(.*)\1$/, '$2')

/** One comparison as its value, or null when it isn't a shape the canvas summarises. */
function summarizeComparison(part: string): string | null {
  const inList = /^[\w.?]+\s+in\s+\[(.*)\]$/.exec(part)
  if (inList) {
    const items = inList[1].split(',').map((i) => literal(i))
    return items.length === 0 || items.some((i) => i === '')
      ? null
      : items.map((i) => (i === 'nil' ? 'none' : i)).join('/')
  }
  const compare = /^[\w.?]+\s*(==|!=|>=|<=|>|<)\s*('[^']*'|"[^"]*"|[\w.-]+)$/.exec(part)
  if (!compare) return null
  const [, op, value] = compare
  if (op === '==') return literal(value)
  if (op === '!=') return `not ${literal(value)}`
  return /^'|^"/.test(value) ? null : `${op} ${value}`
}

/**
 * A condition short enough for an edge label: a comparison reads as its value (`x == 'a'` is `a`, `x != 'a'` is `not a`,
 * `x in [nil, 'a']` is `none/a`, `x >= 5` is `>= 5`); `&&` joins with ` · ` and `||` with ` or `. Any other condition
 * is shortened. The result is at most `CONDITION_SUMMARY_MAX` characters.
 */
export function conditionSummary(condition: string): string {
  const parts = splitLogical(condition)
  let text = ''
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 1) {
      text += parts[i]
      continue
    }
    const summary = summarizeComparison(parts[i])
    if (summary === null) return shortenCondition(condition, CONDITION_SUMMARY_MAX)
    text += summary
  }
  return shortenCondition(text, CONDITION_SUMMARY_MAX)
}

/**
 * The variable and the summarised value of a condition's first comparison (`x == 'a' && …` is `x` and `a`), or null when
 * the condition doesn't start with a comparison the canvas summarises.
 */
export function leadingComparison(condition: string): { variable: string; value: string } | null {
  const first = splitLogical(condition)[0]
  const value = summarizeComparison(first)
  const variable = /^[\w.?]+/.exec(first)?.[0]
  return value === null || variable === undefined ? null : { variable, value }
}
