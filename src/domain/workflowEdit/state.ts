import type { ArtifactRef, WorkflowDefinition } from '@/domain/artifacts/types'
import type { NodePosition } from '@/domain/editorMeta'
import { jsonEqual, type JsonValue } from '@/domain/json/parse'
import { findArtifact, type Workspace } from '@/domain/workspace'

/** A node or edge by file index and id; the id guards against the entry at that index having changed. */
export type EditSelection = { element: 'node' | 'edge'; index: number; id: string } | null

export interface Centre {
  x: number
  y: number
}

export interface EditorState {
  definition: WorkflowDefinition
  /** Node centres by id; every drawn node from the moment the editor opens (`fillPositions`). */
  positions: ReadonlyMap<string, NodePosition>
  /** Region names by the id of the region's split node; a missing map holds none. */
  regionNames?: ReadonlyMap<string, string>
  /**
   * The members of each region's `.layout` entry that Studio doesn't know, by the id of the region's split node. They
   * travel with the split, as a node position's do, so a rename or a reset of the name keeps them.
   */
  regionExtras?: ReadonlyMap<string, Record<string, JsonValue>>
  /** The layout file's `regions` isn't a list: names can't be set, and a save leaves the member as it was. */
  regionsReadOnly?: boolean
}

/** The state the files on disk hold. */
export type SavedBaseline = EditorState

/** `stored` plus a centre for every id in `centres` that `stored` lacks. Stored entries keep their extra members. */
export function fillPositions(
  stored: ReadonlyMap<string, NodePosition>,
  centres: ReadonlyMap<string, Centre>,
): ReadonlyMap<string, NodePosition> {
  const out = new Map(stored)
  for (const [id, centre] of centres) {
    if (!out.has(id)) out.set(id, { x: centre.x, y: centre.y })
  }
  return out
}

/** True when both maps hold the same ids with the same centres and extra members. */
export function samePositions(a: ReadonlyMap<string, NodePosition>, b: ReadonlyMap<string, NodePosition>): boolean {
  if (a === b) return true
  if (a.size !== b.size) return false
  for (const [id, p] of a) {
    const q = b.get(id)
    if (q === undefined || p.x !== q.x || p.y !== q.y) return false
    if (!jsonEqual(p.extra ?? {}, q.extra ?? {})) return false
  }
  return true
}

/** True when both maps name the same splits the same way; a missing map holds none. */
export function sameRegionNames(
  a: ReadonlyMap<string, string> | undefined,
  b: ReadonlyMap<string, string> | undefined,
): boolean {
  if (a === b) return true
  const x = a ?? new Map<string, string>()
  const y = b ?? new Map<string, string>()
  if (x.size !== y.size) return false
  for (const [split, name] of x) if (y.get(split) !== name) return false
  return true
}

/** True when both maps hold the same entries; a missing map holds none. */
export function sameRegionExtras(
  a: ReadonlyMap<string, Record<string, JsonValue>> | undefined,
  b: ReadonlyMap<string, Record<string, JsonValue>> | undefined,
): boolean {
  if (a === b) return true
  const x = a ?? new Map<string, Record<string, JsonValue>>()
  const y = b ?? new Map<string, Record<string, JsonValue>>()
  if (x.size !== y.size) return false
  for (const [split, extra] of x) {
    const other = y.get(split)
    if (other === undefined || !jsonEqual(extra, other)) return false
  }
  return true
}

/** The nodes' ids and types and the edges' ids and ends, in order, as JSON text. */
export function structureKey(d: WorkflowDefinition): string {
  return JSON.stringify([d.nodes.map((n) => [n.id, n.type]), d.edges.map((e) => [e.id, e.source_id, e.target_id])])
}

export function isDirty(present: EditorState, saved: SavedBaseline): boolean {
  return (
    !jsonEqual(present.definition as unknown as JsonValue, saved.definition as unknown as JsonValue) ||
    !samePositions(present.positions, saved.positions) ||
    !sameRegionNames(present.regionNames, saved.regionNames) ||
    !sameRegionExtras(present.regionExtras, saved.regionExtras)
  )
}

/** Whether a save needs the layout file: a node moved, a region was named, or nodes or edges were added, removed or renamed. */
export function layoutPartNeeded(present: EditorState, saved: SavedBaseline): boolean {
  return (
    !samePositions(present.positions, saved.positions) ||
    !sameRegionNames(present.regionNames, saved.regionNames) ||
    !sameRegionExtras(present.regionExtras, saved.regionExtras) ||
    structureKey(present.definition) !== structureKey(saved.definition)
  )
}

/** The node or edge a JSON pointer such as `/nodes/2/id` points into; null for any other pointer. */
export function selectionForPointer(d: WorkflowDefinition, pointer: string): EditSelection {
  const match = /^\/(nodes|edges)\/(\d+)(?:\/|$)/.exec(pointer)
  if (match === null) return null
  const index = Number(match[2])
  const entry = match[1] === 'nodes' ? d.nodes[index] : d.edges[index]
  if (entry === undefined) return null
  return { element: match[1] === 'nodes' ? 'node' : 'edge', index, id: typeof entry.id === 'string' ? entry.id : '' }
}

/**
 * `ws` with this workflow's model value replaced, to build a reference index over an edit in progress. It is never
 * passed to a prepare function: its sources are the ones on disk.
 */
export function previewWorkspace(ws: Workspace, ref: ArtifactRef, definition: WorkflowDefinition): Workspace {
  const artifact = findArtifact(ws, ref)
  if (artifact === undefined || artifact.model?.kind !== 'workflow') return ws
  const replaced = { ...artifact, model: { kind: 'workflow' as const, value: definition } }
  return {
    ...ws,
    bundles: ws.bundles.map((b) =>
      b.name === ref.bundle ? { ...b, artifacts: b.artifacts.map((a) => (a === artifact ? replaced : a)) } : b,
    ),
  }
}
