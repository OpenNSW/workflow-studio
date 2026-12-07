import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact, ArtifactRef, LoadError } from '@/domain/artifacts/types'
import { oneLine, type PreparedLayoutSave } from '@/domain/change'
import { parseJson, setMember, type JsonValue } from '@/domain/json/parse'
import { StudioError, type FileWrite, type WorkspaceStore } from '@/domain/storage'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { layoutPathFor } from '@/shared/paths'

const LAYOUT_SCHEMA = 'workflow-studio/layout@1'

export interface NodePosition {
  /** The node's centre, in canvas pixels. */
  x: number
  /** The node's centre, in canvas pixels. */
  y: number
  /** Members of the entry the studio doesn't know, kept as they were. */
  extra?: Record<string, JsonValue>
}

export interface RegionMeta {
  /** The name shown for the region that starts at the split gateway; absent when the entry holds only other members. */
  name?: string
  /** Members of the entry the studio doesn't know, kept as they were. */
  extra?: Record<string, JsonValue>
}

export interface WorkflowEditorMeta {
  /** Present only when the user pinned the workflow's level. */
  level?: 'macro' | 'task'
  nodes: Map<string, NodePosition>
  /** Top-level members the studio doesn't know, kept as they were; includes a `level` other than `macro` or `task`. */
  extra?: Record<string, JsonValue>
  /** `nodes` entries the studio can't place (no id, a repeated id, a missing or non-numeric `x` or `y`), kept as they were. */
  unmodelledNodes?: JsonValue[]
  /** Region names by the id of the region's split gateway. */
  regions?: Map<string, RegionMeta>
  /** `regions` entries the studio can't model (no string `split`, a `name` that isn't a non-empty string, a repeated `split`), kept as they were. */
  unmodelledRegions?: JsonValue[]
  /** Set when `regions` isn't a list: it stays in `extra` untouched and names can't be edited. */
  regionsReadOnly?: true
}

export interface LoadedEditorMeta {
  meta: WorkflowEditorMeta
  source: { text: string; etag: string } | null
  /** Why the file's content was ignored; null when it was read or doesn't exist. The meta is empty when set. */
  error: LoadError | null
  /** Things in a layout that was read that the user should know; empty when there are none. */
  warnings: string[]
}

export interface SaveEditorMetaOptions {
  /** Allows replacing a layout file that doesn't parse as a layout. */
  overwriteInvalid?: boolean
}

export interface LevelPins {
  /** The pinned level, by workflow path. */
  pins: Map<string, 'macro' | 'task'>
  /** Why a workflow's layout file couldn't be read or isn't a layout, by workflow path. */
  errors: Map<string, LoadError>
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

/** The `regions` entries to write: modelled ones sorted by split (only splits in `ids`), then the unmodelled ones as they were. */
function regionEntries(meta: WorkflowEditorMeta, ids: ReadonlySet<string>): JsonValue[] {
  const modelled = [...(meta.regions ?? new Map<string, RegionMeta>()).entries()]
    .filter(([split]) => ids.has(split))
    .sort(([a], [b]) => byCodeUnit(a, b))
    .map(([split, region]) => {
      const entry: { [k: string]: JsonValue } = {}
      setMember(entry, 'split', split)
      if (region.name !== undefined) setMember(entry, 'name', region.name)
      for (const key of Object.keys(region.extra ?? {}).sort(byCodeUnit)) {
        setMember(entry, key, (region.extra as Record<string, JsonValue>)[key])
      }
      return entry
    })
  return [...modelled, ...(meta.unmodelledRegions ?? [])]
}

/**
 * The text of a layout file: `schema`, `level`, `nodes` sorted by id (only ids in `nodeIds`), then the other members
 * sorted by name: unknown ones and `regions`, which holds region names sorted by split. A repeated node id or split keeps
 * its later entries as they were.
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
  const allNodeTexts = [...nodeTexts, ...(meta.unmodelledNodes ?? []).map((entry) => `    ${nested(entry, '    ')}`)]
  const top: [string, string][] = [['schema', JSON.stringify(LAYOUT_SCHEMA)]]
  if (meta.level !== undefined) top.push(['level', JSON.stringify(meta.level)])
  top.push(['nodes', allNodeTexts.length === 0 ? '[]' : `[\n${allNodeTexts.join(',\n')}\n  ]`])
  const reserved = meta.level === undefined ? ['schema', 'nodes'] : ['schema', 'nodes', 'level']
  const later: [string, string][] = Object.keys(meta.extra ?? {})
    .filter((k) => !reserved.includes(k))
    .map((key) => [key, nested((meta.extra as Record<string, JsonValue>)[key], '  ')])
  const regions = regionEntries(meta, ids)
  if (regions.length > 0) later.push(['regions', nested(regions, '  ')])
  later.sort(([a], [b]) => byCodeUnit(a, b))
  top.push(...later)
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

function layoutError(message: string): { error: LoadError } {
  return { error: { code: 'invalid_layout', message } }
}

function readRegions(entries: JsonValue[], meta: WorkflowEditorMeta): void {
  const regions = new Map<string, RegionMeta>()
  const unmodelled: JsonValue[] = []
  for (const entry of entries) {
    if (
      !isJsonObject(entry) ||
      typeof entry.split !== 'string' ||
      (Object.hasOwn(entry, 'name') && (typeof entry.name !== 'string' || entry.name === '')) ||
      regions.has(entry.split)
    ) {
      unmodelled.push(entry)
      continue
    }
    const region: RegionMeta = typeof entry.name === 'string' ? { name: entry.name } : {}
    const extra = extraMembers(entry, ['split', 'name'])
    if (extra) region.extra = extra
    regions.set(entry.split, region)
  }
  if (regions.size > 0) meta.regions = regions
  if (unmodelled.length > 0) meta.unmodelledRegions = unmodelled
}

function readEditorMeta(text: string): { meta: WorkflowEditorMeta } | { error: LoadError } {
  const parsed = parseJson(text)
  if (!parsed.ok) return { error: { code: parsed.error.code, message: parsed.error.message } }
  const root = parsed.value
  if (!isJsonObject(root)) return layoutError('a layout file must be a JSON object')
  if (root.schema !== LAYOUT_SCHEMA) return layoutError(`the layout schema must be "${LAYOUT_SCHEMA}"`)
  if (Object.hasOwn(root, 'nodes') && !Array.isArray(root.nodes)) return layoutError('nodes must be an array')
  const nodes = new Map<string, NodePosition>()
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
    const position: NodePosition = { x: entry.x, y: entry.y }
    const extra = extraMembers(entry, ['id', 'x', 'y'])
    if (extra) position.extra = extra
    nodes.set(entry.id, position)
  }
  const meta: WorkflowEditorMeta = { nodes }
  const known = ['schema', 'nodes']
  if (Object.hasOwn(root, 'regions')) {
    if (Array.isArray(root.regions)) {
      known.push('regions')
      readRegions(root.regions, meta)
    } else {
      meta.regionsReadOnly = true
    }
  }
  const levelKnown = root.level === 'macro' || root.level === 'task'
  if (levelKnown) meta.level = root.level as 'macro' | 'task'
  const extra = extraMembers(root, levelKnown ? [...known, 'level'] : known)
  if (extra) meta.extra = extra
  if (unmodelled.length > 0) meta.unmodelledNodes = unmodelled
  return { meta }
}

/**
 * Reads a layout file; null when it isn't JSON, isn't an object, has another schema or a non-array `nodes`.
 * Members and node entries the studio doesn't model are kept so a save writes them back. A repeated node id or region split keeps the first as the modelled entry and the later ones as they were.
 */
export function parseEditorMeta(text: string): WorkflowEditorMeta | null {
  const result = readEditorMeta(text)
  return 'meta' in result ? result.meta : null
}

function emptyMeta(): WorkflowEditorMeta {
  return { nodes: new Map() }
}

/** Loads a workflow's layout. A missing file is an empty layout; a file that isn't a layout is an empty layout with `error` set. */
export async function loadEditorMeta(store: WorkspaceStore, workflow: Artifact): Promise<LoadedEditorMeta> {
  const path = editorMetaPath(workflow.path)
  if (path === null) return { meta: emptyMeta(), source: null, error: null, warnings: [] }
  const [result] = await store.read([path])
  if (!result.ok) {
    if (result.code === 'not_found') return { meta: emptyMeta(), source: null, error: null, warnings: [] }
    throw new StudioError(result.code, result.message, path)
  }
  const source = { text: result.text, etag: result.etag }
  const read = readEditorMeta(result.text)
  if ('error' in read)
    return {
      meta: emptyMeta(),
      source,
      error: { ...read.error, message: `${path}: ${read.error.message}` },
      warnings: [],
    }
  const warnings = read.meta.regionsReadOnly ? [`${path}: regions isn't a list; region names are read-only`] : []
  return { meta: read.meta, source, error: null, warnings }
}

type LayoutWrite =
  | { path: string; text: string; write: FileWrite }
  /** The text equals `previous`, so nothing is written. */
  | { path: string; text: string; unchanged: { text: string; etag: string } }

/** The checks and serialization of a layout save. */
function layoutWrite(
  workflow: Artifact,
  meta: WorkflowEditorMeta,
  previous: LoadedEditorMeta['source'],
  options: SaveEditorMetaOptions,
): LayoutWrite {
  const path = editorMetaPath(workflow.path)
  if (path === null) throw new StudioError('invalid_path', `no layout file for ${workflow.path}`, workflow.path)
  const model = workflow.model
  if (model?.kind !== 'workflow') {
    throw new StudioError('artifact_has_load_error', `${workflow.path} is not a loaded workflow`, workflow.path)
  }
  if (previous !== null && !options.overwriteInvalid) {
    const read = readEditorMeta(previous.text)
    if ('error' in read) {
      throw new StudioError(
        'invalid_layout',
        `${path} isn't a layout file (${read.error.message}); saving would replace it`,
        path,
      )
    }
  }
  const nodeIds = model.value.nodes.map((n) => n.id)
  const text = serializeEditorMeta(meta, nodeIds)
  if (previous !== null && previous.text === text) return { path, text, unchanged: previous }
  return { path, text, write: { path, text, ifMatch: previous?.etag ?? null } }
}

/**
 * Prepares writing a workflow's layout, without touching a store. `workflow` is looked up in `ws`, so the node ids that
 * decide which positions are kept are the workflow's as `ws` has it, including changes made by earlier parts. The part
 * has no write when the text equals `previous`. Refuses with `invalid_layout` to replace a `previous` that isn't a
 * layout unless `overwriteInvalid` is set.
 */
export function prepareEditorMetaSave(
  ws: Workspace,
  workflow: ArtifactRef,
  meta: WorkflowEditorMeta,
  previous: LoadedEditorMeta['source'],
  options: SaveEditorMetaOptions = {},
): PreparedLayoutSave {
  const artifact = findArtifact(ws, workflow)
  if (!artifact) {
    throw new StudioError('unknown_artifact', `no ${workflow.kind} "${workflow.id}" in bundle ${workflow.bundle}`)
  }
  const planned = layoutWrite(artifact, meta, previous, options)
  const { path, text } = planned
  return {
    kind: 'layout_save',
    base: ws,
    workspace: ws,
    writes: 'write' in planned ? [planned.write] : [],
    summary: oneLine(`Update layout of workflow ${artifact.ref.id}`),
    workflowPath: artifact.path,
    layoutPath: path,
    text,
    previous,
  }
}

/**
 * Writes a workflow's layout. Nothing is written when the text equals `previous`.
 * Refuses with `invalid_layout` to replace a `previous` that isn't a layout unless `overwriteInvalid` is set.
 */
export async function saveEditorMeta(
  store: WorkspaceStore,
  workflow: Artifact,
  meta: WorkflowEditorMeta,
  previous: LoadedEditorMeta['source'],
  options: SaveEditorMetaOptions = {},
): Promise<{ source: { text: string; etag: string }; written: boolean }> {
  const planned = layoutWrite(workflow, meta, previous, options)
  if ('unchanged' in planned) return { source: planned.unchanged, written: false }
  const { path, text } = planned
  const result = await store.applyChange({
    writes: [planned.write],
    summary: oneLine(`Update layout of workflow ${workflow.ref.id}`),
  })
  const file = result.files.find((f) => f.path === path)
  if (!file) throw new StudioError('io', `the store did not report ${path}`, path)
  return { source: { text, etag: file.etag }, written: true }
}

/** The pinned level of every workflow whose layout file pins one, and the workflows whose layout file couldn't be read or isn't a layout. */
export async function loadLevelPins(store: WorkspaceStore, ws: Workspace): Promise<LevelPins> {
  const workflows = ws.bundles.flatMap((b) => b.artifacts).filter((a) => a.model?.kind === 'workflow')
  const paths = new Map<string, string>()
  for (const w of workflows) {
    const layout = editorMetaPath(w.path)
    if (layout !== null) paths.set(layout, w.path)
  }
  const out: LevelPins = { pins: new Map(), errors: new Map() }
  if (paths.size === 0) return out
  for (const result of await store.read([...paths.keys()])) {
    const workflowPath = paths.get(result.path)
    if (workflowPath === undefined) continue
    if (!result.ok) {
      if (result.code !== 'not_found') out.errors.set(workflowPath, { code: result.code, message: result.message })
      continue
    }
    const read = readEditorMeta(result.text)
    if ('error' in read) {
      out.errors.set(workflowPath, { ...read.error, message: `${result.path}: ${read.error.message}` })
      continue
    }
    if (read.meta.level !== undefined) out.pins.set(workflowPath, read.meta.level)
  }
  return out
}
