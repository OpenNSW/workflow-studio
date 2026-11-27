import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact } from '@/domain/artifacts/types'
import { parseJson, type JsonValue } from '@/domain/json/parse'
import { StudioError, type WorkspaceStore } from '@/domain/storage'
import type { Workspace } from '@/domain/workspace'
import { layoutPathFor } from '@/shared/paths'

const LAYOUT_SCHEMA = 'workflow-studio/layout@1'

export interface NodePosition {
  x: number
  y: number
  /** Members of the entry the studio doesn't know, kept as they were. */
  extra?: Record<string, JsonValue>
}

export interface WorkflowEditorMeta {
  /** Present only when the user pinned the workflow's level. */
  level?: 'macro' | 'task'
  nodes: Map<string, NodePosition>
  /** Top-level members the studio doesn't know, kept as they were. */
  extra?: Record<string, JsonValue>
}

export interface LoadedEditorMeta {
  meta: WorkflowEditorMeta
  source: { text: string; etag: string } | null
}

/** The layout file beside a workflow file; null when the path is not a workflow `.json` file in a directory. */
export function editorMetaPath(workflowPath: string): string | null {
  return layoutPathFor(workflowPath)
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

function wholeNumber(n: number, what: string): number {
  if (!Number.isFinite(n)) throw new StudioError('invalid_value', `${what} must be a finite number`)
  return Math.round(n) + 0
}

/** `JSON.stringify(v, null, 2)`, indented to sit inside an object member at `indent`. */
function nested(v: JsonValue, indent: string): string {
  return JSON.stringify(v, null, 2).replace(/\n/g, `\n${indent}`)
}

function objectText(members: [string, string][], indent: string): string {
  if (members.length === 0) return '{}'
  const inner = `${indent}  `
  const lines = members.map(([key, text]) => `${inner}${JSON.stringify(key)}: ${text}`)
  return `{\n${lines.join(',\n')}\n${indent}}`
}

/**
 * The text of a layout file: `schema`, `level`, `nodes` sorted by id (only ids in `nodeIds`), then unknown members sorted.
 * Written member by member so the order does not depend on how the engine orders integer-like keys.
 */
export function serializeEditorMeta(meta: WorkflowEditorMeta, nodeIds: readonly string[]): string {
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
  const top: [string, string][] = [['schema', JSON.stringify(LAYOUT_SCHEMA)]]
  if (meta.level !== undefined) top.push(['level', JSON.stringify(meta.level)])
  top.push(['nodes', nodeTexts.length === 0 ? '[]' : `[\n${nodeTexts.join(',\n')}\n  ]`])
  for (const key of Object.keys(meta.extra ?? {}).sort(byCodeUnit)) {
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

/** Reads a layout file; null when it isn't JSON, isn't an object, or has another schema. A duplicate node id keeps the first. */
export function parseEditorMeta(text: string): WorkflowEditorMeta | null {
  const parsed = parseJson(text)
  if (!parsed.ok || !isJsonObject(parsed.value) || parsed.value.schema !== LAYOUT_SCHEMA) return null
  const root = parsed.value
  const nodes = new Map<string, NodePosition>()
  if (Array.isArray(root.nodes)) {
    for (const entry of root.nodes) {
      if (!isJsonObject(entry) || typeof entry.id !== 'string' || nodes.has(entry.id)) continue
      if (typeof entry.x !== 'number' || typeof entry.y !== 'number') continue
      const position: NodePosition = { x: entry.x, y: entry.y }
      const extra = extraMembers(entry, ['id', 'x', 'y'])
      if (extra) position.extra = extra
      nodes.set(entry.id, position)
    }
  }
  const meta: WorkflowEditorMeta = { nodes }
  if (root.level === 'macro' || root.level === 'task') meta.level = root.level
  const extra = extraMembers(root, ['schema', 'level', 'nodes'])
  if (extra) meta.extra = extra
  return meta
}

function emptyMeta(): WorkflowEditorMeta {
  return { nodes: new Map() }
}

/** Loads a workflow's layout. A missing file is an empty layout; a file that doesn't parse is an empty layout with a warning. */
export async function loadEditorMeta(store: WorkspaceStore, workflow: Artifact): Promise<LoadedEditorMeta> {
  const path = editorMetaPath(workflow.path)
  if (path === null) return { meta: emptyMeta(), source: null }
  const [result] = await store.read([path])
  if (!result.ok) {
    if (result.code === 'not_found') return { meta: emptyMeta(), source: null }
    throw new StudioError(result.code, result.message, path)
  }
  const meta = parseEditorMeta(result.text)
  if (meta === null) console.warn(`${path} is not a layout file; its positions are ignored`)
  return { meta: meta ?? emptyMeta(), source: { text: result.text, etag: result.etag } }
}

/** Writes a workflow's layout. Nothing is written when the text equals `previous`. */
export async function saveEditorMeta(
  store: WorkspaceStore,
  workflow: Artifact,
  meta: WorkflowEditorMeta,
  previous: LoadedEditorMeta['source'],
): Promise<{ source: { text: string; etag: string }; written: boolean }> {
  const path = editorMetaPath(workflow.path)
  if (path === null) throw new StudioError('invalid_path', `no layout file for ${workflow.path}`, workflow.path)
  const model = workflow.model
  if (model?.kind !== 'workflow') {
    throw new StudioError('artifact_has_load_error', `${workflow.path} is not a loaded workflow`, workflow.path)
  }
  const nodeIds = model.value.nodes.map((n) => n.id).filter((id): id is string => typeof id === 'string')
  const text = serializeEditorMeta(meta, nodeIds)
  if (previous !== null && previous.text === text) return { source: previous, written: false }
  const result = await store.applyChange({
    writes: [{ path, text, ifMatch: previous?.etag ?? null }],
    summary: `Update layout of workflow ${workflow.ref.id}`,
  })
  const file = result.files.find((f) => f.path === path)
  if (!file) throw new StudioError('io', `the store did not report ${path}`, path)
  return { source: { text, etag: file.etag }, written: true }
}

/** The pinned level of every workflow whose layout file pins one, by workflow path. */
export async function loadLevelPins(store: WorkspaceStore, ws: Workspace): Promise<Map<string, 'macro' | 'task'>> {
  const workflows = ws.bundles.flatMap((b) => b.artifacts).filter((a) => a.model?.kind === 'workflow')
  const paths = new Map<string, string>()
  for (const w of workflows) {
    const layout = editorMetaPath(w.path)
    if (layout !== null) paths.set(layout, w.path)
  }
  const pins = new Map<string, 'macro' | 'task'>()
  if (paths.size === 0) return pins
  for (const result of await store.read([...paths.keys()])) {
    if (!result.ok) {
      if (result.code === 'not_found') continue
      throw new StudioError(result.code, result.message, result.path)
    }
    const level = parseEditorMeta(result.text)?.level
    const workflowPath = paths.get(result.path)
    if (level !== undefined && workflowPath !== undefined) pins.set(workflowPath, level)
  }
  return pins
}
