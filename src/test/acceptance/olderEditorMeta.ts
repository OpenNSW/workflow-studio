// The layout reader and writer of a studio that predates region names: a frozen copy of `parseEditorMeta` and
// `serializeEditorMeta` from src/domain/editorMeta.ts at commit 0cb125b (#20), cut down to those two functions. #21's
// AT-N1 checks that such a studio keeps the new `regions` member as an unknown member and writes the same bytes back.
// Don't update it to follow the studio: it stands for a release that is already out.
import { isJsonObject } from '@/domain/artifacts/parse'
import { parseJson, type JsonValue } from '@/domain/json/parse'

const LAYOUT_SCHEMA = 'workflow-studio/layout@1'

export interface OlderNodePosition {
  x: number
  y: number
  extra?: Record<string, JsonValue>
}

export interface OlderEditorMeta {
  level?: 'macro' | 'task'
  nodes: Map<string, OlderNodePosition>
  extra?: Record<string, JsonValue>
  unmodelledNodes?: JsonValue[]
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

function wholeNumber(n: number, what: string): number {
  if (!Number.isFinite(n)) throw new Error(`${what} must be a finite number`)
  return Math.round(n) + 0
}

function nested(v: JsonValue, indent: string): string {
  return JSON.stringify(v, null, 2).replace(/\n/g, `\n${indent}`)
}

function objectText(members: [string, string][], indent: string): string {
  if (members.length === 0) return '{}'
  const inner = `${indent}  `
  const lines = members.map(([key, text]) => `${inner}${JSON.stringify(key)}: ${text}`)
  return `{\n${lines.join(',\n')}\n${indent}}`
}

export function olderSerializeEditorMeta(meta: OlderEditorMeta, nodeIds: readonly string[]): string {
  const ids = new Set(nodeIds)
  const entries = [...meta.nodes.entries()].filter(([id]) => ids.has(id)).sort(([a], [b]) => byCodeUnit(a, b))
  const nodeTexts = entries.map(([id, pos]) => {
    const members: [string, string][] = [
      ['id', JSON.stringify(id)],
      ['x', String(wholeNumber(pos.x, `x of node ${id}`))],
      ['y', String(wholeNumber(pos.y, `y of node ${id}`))],
    ]
    for (const key of Object.keys(pos.extra ?? {}).sort(byCodeUnit)) {
      members.push([key, nested((pos.extra as Record<string, JsonValue>)[key], '      ')])
    }
    return `    ${objectText(members, '    ')}`
  })
  const allNodeTexts = [...nodeTexts, ...(meta.unmodelledNodes ?? []).map((entry) => `    ${nested(entry, '    ')}`)]
  const top: [string, string][] = [['schema', JSON.stringify(LAYOUT_SCHEMA)]]
  if (meta.level !== undefined) top.push(['level', JSON.stringify(meta.level)])
  top.push(['nodes', allNodeTexts.length === 0 ? '[]' : `[\n${allNodeTexts.join(',\n')}\n  ]`])
  const reserved = meta.level === undefined ? ['schema', 'nodes'] : ['schema', 'nodes', 'level']
  for (const key of Object.keys(meta.extra ?? {})
    .filter((k) => !reserved.includes(k))
    .sort(byCodeUnit)) {
    top.push([key, nested((meta.extra as Record<string, JsonValue>)[key], '  ')])
  }
  return `${objectText(top, '')}\n`
}

function extraMembers(obj: Record<string, JsonValue>, known: readonly string[]): Record<string, JsonValue> | undefined {
  const keys = Object.keys(obj).filter((k) => !known.includes(k))
  if (keys.length === 0) return undefined
  const out: Record<string, JsonValue> = {}
  for (const key of keys)
    Object.defineProperty(out, key, { value: obj[key], enumerable: true, writable: true, configurable: true })
  return out
}

export function olderParseEditorMeta(text: string): OlderEditorMeta | null {
  const parsed = parseJson(text)
  if (!parsed.ok) return null
  const root = parsed.value
  if (!isJsonObject(root)) return null
  if (root.schema !== LAYOUT_SCHEMA) return null
  if (Object.hasOwn(root, 'nodes') && !Array.isArray(root.nodes)) return null
  const nodes = new Map<string, OlderNodePosition>()
  const unmodelled: JsonValue[] = []
  for (const entry of Array.isArray(root.nodes) ? root.nodes : []) {
    if (
      !isJsonObject(entry) ||
      typeof entry.id !== 'string' ||
      nodes.has(entry.id) ||
      typeof entry.x !== 'number' ||
      typeof entry.y !== 'number'
    ) {
      unmodelled.push(entry)
      continue
    }
    const position: OlderNodePosition = { x: entry.x, y: entry.y }
    const extra = extraMembers(entry, ['id', 'x', 'y'])
    if (extra) position.extra = extra
    nodes.set(entry.id, position)
  }
  const meta: OlderEditorMeta = { nodes }
  const levelKnown = root.level === 'macro' || root.level === 'task'
  if (levelKnown) meta.level = root.level as 'macro' | 'task'
  const extra = extraMembers(root, levelKnown ? ['schema', 'level', 'nodes'] : ['schema', 'nodes'])
  if (extra) meta.extra = extra
  if (unmodelled.length > 0) meta.unmodelledNodes = unmodelled
  return meta
}
