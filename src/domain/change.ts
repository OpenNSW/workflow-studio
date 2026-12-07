import type { ArtifactRef } from '@/domain/artifacts/types'
import { StudioError, type FileWrite, type WorkspaceStore } from '@/domain/storage'
import type { Bundle, Workspace } from '@/domain/workspace'
import { overlappingPaths, workflowPathForLayout } from '@/shared/paths'

/** Stand-in etag of a file a prepared part writes; never a real etag (those are quoted or hex). */
export const PENDING_ETAG = 'pending'

interface PreparedBase {
  /** What the part was prepared against. */
  base: Workspace
  /** After the part; written sources carry PENDING_ETAG. The same object as `base` for a no-op. */
  workspace: Workspace
  /** In order; empty for a no-op. */
  writes: FileWrite[]
  /** One line for this part alone. */
  summary: string
}

export interface PreparedArtifactSave extends PreparedBase {
  kind: 'artifact_save'
  ref: ArtifactRef
}

export interface PreparedCreate extends PreparedBase {
  kind: 'create'
  refs: ArtifactRef[]
}

export interface PreparedLayoutSave extends PreparedBase {
  kind: 'layout_save'
  workflowPath: string
  layoutPath: string
  text: string
  previous: { text: string; etag: string } | null
}

export type PreparedPart = PreparedArtifactSave | PreparedCreate | PreparedLayoutSave
export type PrepareStep = (ws: Workspace) => PreparedPart | Promise<PreparedPart>

/**
 * Runs each step on the previous step's workspace (the first on `ws`). Only prepare functions may change a prepared
 * workspace: the chain check covers pending sources only, so a hand edit to a settled source is not detected.
 */
export async function prepareChain(ws: Workspace, steps: readonly PrepareStep[]): Promise<PreparedPart[]> {
  const parts: PreparedPart[] = []
  let current = ws
  for (const step of steps) {
    const part = await step(current)
    parts.push(part)
    current = part.workspace
  }
  return parts
}

/** `text` on one line: each run of line breaks and the space around it becomes one space. */
export function oneLine(text: string): string {
  return text.replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ')
}

export interface AppliedChange {
  /** The last part's workspace, settled. */
  workspace: Workspace
  /** By workflow path, for every layout part. */
  layouts: Map<string, { text: string; etag: string }>
  /** False when no store call was made. */
  written: boolean
  revision: string | null
}

interface PendingSource {
  path: string
  text: string
}

/** The artifact and manifest sources of `ws` that still hold PENDING_ETAG. */
function pendingSources(ws: Workspace): PendingSource[] {
  const out: PendingSource[] = []
  for (const bundle of ws.bundles) {
    if (bundle.manifestSource?.etag === PENDING_ETAG) {
      out.push({ path: bundle.manifestPath, text: bundle.manifestSource.text })
    }
    for (const a of bundle.artifacts) {
      if (a.source?.etag === PENDING_ETAG) out.push({ path: a.path, text: a.source.text })
    }
  }
  return out
}

/** The paths of `parts`' writes that are not layout files. */
function nonLayoutWrites(parts: readonly PreparedPart[]): FileWrite[] {
  return parts.flatMap((p) => p.writes).filter((w) => workflowPathForLayout(w.path) === null)
}

function chainError(index: number, message: string, path?: string): StudioError {
  return index === 0
    ? new StudioError('unsettled_workspace', message, path)
    : new StudioError('unchained_parts', message, path)
}

/**
 * Part `index` (or the end of the chain, when `index` is `parts.length`) must be prepared on a workspace whose pending
 * sources are exactly the files the parts before it write, with the text they write.
 */
function checkChainLink(parts: readonly PreparedPart[], index: number): void {
  const workspace = index === parts.length ? parts[index - 1].workspace : parts[index].base
  const expected = nonLayoutWrites(parts.slice(0, index))
  const subject = index === parts.length ? `the last part (part ${index})` : `part ${index + 1}`
  const pending = pendingSources(workspace)
  const expectedPaths = new Set(expected.map((w) => w.path))
  for (const { path, text } of pending) {
    const write = expected.find((w) => w.path === path)
    if (write === undefined) {
      throw chainError(
        index,
        index === 0
          ? `the workspace holds an unsaved version of ${path}; save or discard the earlier change first`
          : `${subject} was not prepared on the workspace after the parts before it: ${path}`,
        path,
      )
    }
    if (write.text !== text) {
      throw chainError(index, `${subject} was prepared on a different version of ${path}`, path)
    }
  }
  const pendingPaths = new Set(pending.map((p) => p.path))
  for (const path of expectedPaths) {
    if (!pendingPaths.has(path)) {
      throw chainError(index, `${subject} was not prepared on the workspace after the parts before it`, path)
    }
  }
}

function settle(ws: Workspace, etags: ReadonlyMap<string, string>): Workspace {
  const settleSource = <S extends { etag: string } | null>(path: string, source: S): S => {
    const etag = etags.get(path)
    return source !== null && source.etag === PENDING_ETAG && etag !== undefined ? { ...source, etag } : source
  }
  const bundles = ws.bundles.map((b): Bundle => {
    const manifestSource = settleSource(b.manifestPath, b.manifestSource)
    const artifacts = b.artifacts.map((a) => {
      const source = settleSource(a.path, a.source)
      return source === a.source ? a : { ...a, source }
    })
    return manifestSource === b.manifestSource && artifacts.every((a, i) => a === b.artifacts[i])
      ? b
      : { ...b, manifestSource, artifacts }
  })
  return bundles.every((b, i) => b === ws.bundles[i]) ? ws : { ...ws, bundles }
}

/**
 * Applies chained parts in one change. Only prepare functions may change a prepared workspace (see `prepareChain`).
 * Nothing reaches the store when the parts are not a settled chain or write one path twice. The store isn't called
 * when no part writes.
 */
export async function applyPrepared(
  store: WorkspaceStore,
  parts: readonly PreparedPart[],
  summary: string,
): Promise<AppliedChange> {
  if (parts.length === 0) throw new StudioError('invalid_value', 'a change needs at least one part')
  if (summary.trim() === '' || /[\r\n]/.test(summary)) {
    throw new StudioError('invalid_value', 'a change summary must be one non-empty line')
  }
  const writes = parts.flatMap((p) => p.writes)
  const clash = overlappingPaths(writes.map((w) => w.path))
  if (clash) {
    throw new StudioError('repeated_path', `a change must not write ${clash[0]} and ${clash[1]} together`, clash[0])
  }
  for (let i = 0; i <= parts.length; i++) checkChainLink(parts, i)

  const last = parts[parts.length - 1]
  const layouts = new Map<string, { text: string; etag: string }>()
  if (writes.length === 0) {
    for (const part of parts)
      if (part.kind === 'layout_save' && part.previous) layouts.set(part.workflowPath, part.previous)
    return { workspace: last.workspace, layouts, written: false, revision: null }
  }

  const result = await store.applyChange({ writes, summary })
  const etags = new Map<string, string>()
  for (const w of writes) {
    const file = result.files.find((f) => f.path === w.path)
    if (!file) throw new StudioError('io', `the store did not report ${w.path}`, w.path)
    etags.set(w.path, file.etag)
  }
  for (const part of parts) {
    if (part.kind !== 'layout_save') continue
    const etag = etags.get(part.layoutPath)
    if (etag !== undefined) layouts.set(part.workflowPath, { text: part.text, etag })
    else if (part.previous) layouts.set(part.workflowPath, part.previous)
  }
  return { workspace: settle(last.workspace, etags), layouts, written: true, revision: result.revision }
}

/** Every path `parts` write, in order. */
export function writtenPaths(parts: readonly PreparedPart[]): string[] {
  return parts.flatMap((p) => p.writes.map((w) => w.path))
}

/**
 * `current` plus what one change wrote, taken from `applied.workspace`. A bundle whose manifest was written takes
 * `applied.workspace`'s bundle, but keeps `current`'s object for every artifact whose path wasn't written. Any other
 * bundle keeps `current`'s, with written artifacts swapped in. `format` and `plugins` come from `current`. Layout paths
 * are ignored: they are not artifacts of a Workspace.
 */
export function mergeWritten(current: Workspace, parts: readonly PreparedPart[], applied: AppliedChange): Workspace {
  const written = new Set(writtenPaths(parts))
  const bundles = current.bundles.map((own): Bundle => {
    const settled = applied.workspace.bundles.find((b) => b.name === own.name)
    if (settled === undefined) return own
    if (written.has(own.manifestPath)) {
      const artifacts = settled.artifacts.map((a) =>
        written.has(a.path) ? a : (own.artifacts.find((c) => c.path === a.path) ?? a),
      )
      return { ...settled, artifacts }
    }
    const artifacts = own.artifacts.map((a) =>
      written.has(a.path) ? (settled.artifacts.find((s) => s.path === a.path) ?? a) : a,
    )
    return artifacts.every((a, i) => a === own.artifacts[i]) ? own : { ...own, artifacts }
  })
  return { ...current, bundles }
}
