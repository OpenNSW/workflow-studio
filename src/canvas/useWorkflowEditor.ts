import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { EditorSessionsContext, type EditorSession } from '@/app/editorSessions'
import { useUnsavedGuard, useUnsavedGuardState } from '@/app/unsavedGuard'
import type { Artifact, ArtifactRef, WorkflowDefinition } from '@/domain/artifacts/types'
import { applyPrepared, mergeWritten, prepareChain, type AppliedChange, type PrepareStep } from '@/domain/change'
import { loadEditorMeta, type LoadedEditorMeta, type NodePosition, type WorkflowEditorMeta } from '@/domain/editorMeta'
import type { JsonValue } from '@/domain/json/parse'
import { gateSave, SaveCheckError, type SaveProblem } from '@/domain/saveCheck'
import { StudioError, type WorkspaceStore } from '@/domain/storage'
import { findArtifact, openWorkspace, type Workspace } from '@/domain/workspace'
import {
  breakCoalescing,
  canRedo,
  canUndo,
  record,
  redo,
  startHistory,
  undo,
  type EditHistory,
} from '@/domain/workflowEdit/history'
import { setNodeText, type EditOutcome, type EditRefusal } from '@/domain/workflowEdit/ops'
import { CONFLICT_MESSAGE, workflowSaveSteps } from '@/domain/workflowEdit/saveSteps'
import { fillPositions, isDirty, type Centre, type EditSelection, type EditorState } from '@/domain/workflowEdit/state'
import { layoutOrFallback } from '@/canvas/graph/layout'
import { centresOf } from '@/canvas/graph/placement'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { selectionKey } from '@/canvas/graph/selection'

/** What #6 calls to save a workflow edit together with the files it creates. */
export interface WorkflowEditSeam {
  ref: ArtifactRef
  /**
   * `workflowSaveSteps` for the session's present state with `task_template_id` set to `templateId` on the node whose id
   * is `nodeId`. Nothing is recorded yet. A stale session refuses as a conflict, as a normal save does.
   * Throws `invalid_value` when no node, or more than one node, has that id, and `layout_unreadable` as a save does.
   */
  saveStepsWith(nodeId: string, templateId: string): PrepareStep[]
  /**
   * Makes the editor read-only (edits, drags, undo, redo and save are ignored, the toolbar says "Saving…" and navigation
   * waits) until the returned function is called. A flow that writes through `saveStepsWith` holds it from before it
   * builds the steps until it has called `commitSaved` or failed.
   */
  lock(): () => void
  /**
   * Takes the state `saveStepsWith` built as the saved baseline, records the same edit on the current state as one
   * history step (so an edit made in between stays unsaved), sets the base etag from
   * `applied.workspace` and the layout source from `applied.layouts`, and breaks coalescing.
   */
  commitSaved(applied: AppliedChange, nodeId: string, templateId: string): void
}

export interface SaveError {
  message: string
  /** The layout file isn't a layout; saving again with `overwriteInvalidLayout` replaces it. */
  replaceLayout: boolean
  /** The file on disk is not the one the editor started from. */
  conflict: boolean
}

export interface WorkflowEditorApi {
  state: EditorState
  /** The level the layout file pins, if it pins one. */
  pinnedLevel: 'macro' | 'task' | undefined
  /** The layout file holds a `regions` member the studio can't read, so region names can't be edited. */
  regionsReadOnly: boolean
  /** The positions to draw: the state's, with the node being dragged where the pointer has it. */
  positionsForView: ReadonlyMap<string, NodePosition>
  canUndo: boolean
  canRedo: boolean
  dirty: boolean
  /** A save, or a flow holding the seam's lock, is under way: the editor is read-only. */
  saving: boolean
  /** True from a successful save until the next edit. */
  justSaved: boolean
  saveError: SaveError | null
  /** The problems that made the last save refuse: errors in the files it would have written. */
  problems: SaveProblem[]
  /** What the check found that didn't block the last save, known once that save completed. */
  notes: SaveProblem[]
  /** Applies an edit and records it; returns why it was refused, or null. */
  apply(op: (s: EditorState) => EditOutcome, coalesceKey?: string): EditRefusal | null
  undo: () => void
  redo: () => void
  save(options?: { overwriteInvalidLayout?: boolean }): Promise<void>
  /** Shows a node at `centre` while it is dragged; null ends the drag. Redraws at most once per animation frame. */
  drag(index: number, centre: Centre | null): void
  /** Drops this session, reloads the workspace from disk and starts the session again from it. */
  discardAndReload(): Promise<void>
  reloadError: string | null
  seam: WorkflowEditSeam
}

export interface WorkflowEditorArgs {
  workspace: Workspace
  store: WorkspaceStore
  artifact: Artifact
  loaded: LoadedEditorMeta | { readFailed: string }
  selection: EditSelection
  onSelectionChange: (s: EditSelection) => void
  onWorkspaceChange: (update: (current: Workspace) => Workspace) => void
}

function definitionOf(artifact: Artifact): WorkflowDefinition {
  if (artifact.model?.kind !== 'workflow') throw new Error(`${artifact.path} is not a loaded workflow`)
  return artifact.model.value
}

/** Every drawn node's centre: the stored ones, and an automatic layout's for the rest. */
function filledPositions(definition: WorkflowDefinition, stored: ReadonlyMap<string, NodePosition>) {
  const { layout } = layoutOrFallback(buildWorkflowGraph(definition), stored)
  return fillPositions(stored, centresOf(layout))
}

function startSession(
  artifact: Artifact,
  loaded: WorkflowEditorArgs['loaded'],
  selection: EditSelection,
): EditorSession {
  const definition = definitionOf(artifact)
  const failed = 'readFailed' in loaded
  const meta: WorkflowEditorMeta = failed ? { nodes: new Map<string, NodePosition>() } : loaded.meta
  const regionNames = new Map<string, string>()
  const regionExtras = new Map<string, Record<string, JsonValue>>()
  for (const [split, region] of meta.regions ?? []) {
    if (region.name !== undefined) regionNames.set(split, region.name)
    if (region.extra !== undefined) regionExtras.set(split, region.extra)
  }
  const state: EditorState = {
    definition,
    positions: filledPositions(definition, meta.nodes),
    regionNames,
    regionExtras,
    ...(meta.regionsReadOnly ? { regionsReadOnly: true } : {}),
  }
  return {
    history: startHistory(state, selection),
    saved: state,
    meta,
    layoutSource: failed ? null : loaded.source,
    layoutReadError: failed ? loaded.readFailed : null,
    baseEtag: artifact.source?.etag ?? '',
  }
}

const LOCKED: EditRefusal = {
  code: 'locked',
  field: 'element',
  message: 'The workflow is being saved; edit it again when that is done',
}

function sameSelection(a: EditSelection, b: EditSelection): boolean {
  return (
    (a === null && b === null) || (a !== null && b !== null && selectionKey(a) === selectionKey(b) && a.id === b.id)
  )
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/**
 * The editing state of one workflow: the present state with its undo history, the dirty flag, and save. The session is
 * kept per workflow path, so every view of the path shows and edits the same one.
 */
export function useWorkflowEditor(args: WorkflowEditorArgs): WorkflowEditorApi {
  const { workspace, store, artifact, loaded, selection, onSelectionChange, onWorkspaceChange } = args
  const sessions = useContext(EditorSessionsContext)
  const path = artifact.path
  const etag = artifact.source?.etag ?? ''

  // An existing session is used, except a clean one that started from another version of the file.
  const [initial] = useState<EditorSession>(() => {
    const existing = sessions.get(path)
    if (
      existing !== undefined &&
      (isDirty(existing.history.present.state, existing.saved) || existing.baseEtag === etag)
    ) {
      return existing
    }
    return startSession(artifact, loaded, selection)
  })
  const stored = useSyncExternalStore(sessions.subscribe, () => sessions.get(path))
  useEffect(() => {
    if (sessions.get(path) !== initial) sessions.set(path, initial)
  }, [sessions, path, initial])
  // A session with nothing unsaved ends with its view: its undo history is not kept for the next time it is opened.
  useEffect(
    () => () => {
      const ended = sessions.get(path)
      if (ended !== undefined && !isDirty(ended.history.present.state, ended.saved)) sessions.drop(path)
    },
    [sessions, path],
  )
  const session = stored ?? initial
  const latest = useCallback((): EditorSession => sessions.get(path) ?? initial, [sessions, path, initial])

  const present = session.history.present.state
  const dirty = isDirty(present, session.saved)
  useUnsavedGuard(dirty, `Unsaved changes to workflow ${artifact.ref.id}`, {
    survivesPush: true,
    sessionKey: path,
    onDiscard: () => sessions.drop(path),
  })

  const selectionRef = useRef(selection)
  useEffect(() => {
    selectionRef.current = selection
  })
  // Locked while a save runs, and while a flow holds the seam's lock; nothing edits meanwhile.
  const [holds, setHolds] = useState(0)
  const holdsRef = useRef(0)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const locked = saving || holds > 0
  const isLocked = () => savingRef.current || holdsRef.current > 0
  const guard = useUnsavedGuardState()
  useEffect(() => {
    guard.setBusy(path, locked)
    return () => guard.setBusy(path, false)
  }, [guard, path, locked])
  const [justSaved, setJustSaved] = useState(false)
  const [saveError, setSaveError] = useState<SaveError | null>(null)
  const [problems, setProblems] = useState<SaveProblem[]>([])
  const [notes, setNotes] = useState<SaveProblem[]>([])
  const [reloadError, setReloadError] = useState<string | null>(null)
  const [dragged, setDragged] = useState<{ id: string; centre: Centre } | null>(null)
  const frame = useRef<number | null>(null)
  const pendingDrag = useRef<{ id: string; centre: Centre } | null>(null)
  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current)
    },
    [],
  )

  const write = useCallback((next: EditorSession) => sessions.set(path, next), [sessions, path])

  function edited(): void {
    setJustSaved(false)
    setSaveError(null)
    setProblems([])
    setNotes([])
  }

  function select(next: EditSelection): void {
    if (sameSelection(next, selectionRef.current)) return
    selectionRef.current = next
    onSelectionChange(next)
  }

  function apply(op: (s: EditorState) => EditOutcome, coalesceKey?: string): EditRefusal | null {
    if (isLocked()) return LOCKED
    const current = latest()
    const out = op(current.history.present.state)
    if (!out.ok) return out.refusal
    let history = current.history
    const before = selectionRef.current
    // A click elsewhere ends a run of coalesced edits, such as the moves of one node.
    if (history.coalesceKey !== null && !sameSelection(history.present.selection, before)) {
      history = breakCoalescing(history)
    }
    history = record(history, out.state, out.selection, before, coalesceKey)
    if (history !== current.history) {
      write({ ...current, history })
      edited()
    }
    select(out.selection)
    return null
  }

  function step(move: (h: EditHistory) => EditHistory): void {
    if (isLocked()) return
    const current = latest()
    const history = move(current.history)
    if (history === current.history) return
    write({ ...current, history })
    edited()
    selectionRef.current = history.present.selection
    onSelectionChange(history.present.selection)
  }

  function cancelDrag(): void {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
    pendingDrag.current = null
    setDragged(null)
  }

  function drag(index: number, centre: Centre | null): void {
    if (centre !== null && isLocked()) return
    if (centre === null) {
      cancelDrag()
      return
    }
    const node = latest().history.present.state.definition.nodes[index]
    if (node === undefined || typeof node.id !== 'string' || node.id === '') return
    pendingDrag.current = { id: node.id, centre }
    if (frame.current === null) {
      frame.current = requestAnimationFrame(() => {
        frame.current = null
        setDragged(pendingDrag.current)
      })
    }
  }

  const positionsForView = useMemo(() => {
    if (dragged === null) return present.positions
    const out = new Map(present.positions)
    out.set(dragged.id, { ...out.get(dragged.id), ...dragged.centre })
    return out
  }, [present.positions, dragged])

  function conflictOrFailure(e: unknown): SaveError {
    if (e instanceof StudioError && e.code === 'conflict') {
      return { message: CONFLICT_MESSAGE(e.path ?? path), replaceLayout: false, conflict: true }
    }
    const message =
      e instanceof StudioError && e.code === 'layout_unreadable' ? e.message : `Couldn’t save: ${messageOf(e)}`
    return { message, replaceLayout: e instanceof StudioError && e.code === 'invalid_layout', conflict: false }
  }

  async function save(options: { overwriteInvalidLayout?: boolean } = {}): Promise<void> {
    if (isLocked()) return
    const current = latest()
    const snapshot = current.history.present.state
    if (!isDirty(snapshot, current.saved)) return
    // A drag still under the pointer is not part of what is saved, so the canvas stops showing it.
    cancelDrag()
    savingRef.current = true
    setSaving(true)
    setSaveError(null)
    setProblems([])
    setNotes([])
    try {
      const steps = workflowSaveSteps({
        ref: artifact.ref,
        present: snapshot,
        saved: current.saved,
        meta: current.meta,
        layoutSource: current.layoutSource,
        layoutReadError: current.layoutReadError,
        baseEtag: current.baseEtag,
        overwriteInvalidLayout: options.overwriteInvalidLayout,
      })
      const parts = await prepareChain(workspace, steps)
      const pins = new Map<string, 'macro' | 'task'>(current.meta.level ? [[path, current.meta.level]] : [])
      // Kept until the change is applied: a failed apply saved nothing, so there is nothing to add notes to.
      const found = gateSave(parts, { pins })
      const applied = await applyPrepared(store, parts, `Edit workflow ${artifact.ref.id}`)
      onWorkspaceChange((c) => mergeWritten(c, parts, applied))
      const after = latest()
      write({
        ...after,
        history: breakCoalescing(after.history),
        saved: snapshot,
        layoutSource: applied.layouts.get(path) ?? after.layoutSource,
        baseEtag: findArtifact(applied.workspace, artifact.ref)?.source?.etag ?? after.baseEtag,
      })
      setNotes(found)
      setJustSaved(true)
    } catch (e) {
      if (e instanceof SaveCheckError) setProblems(e.problems)
      else setSaveError(conflictOrFailure(e))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  async function discardAndReload(): Promise<void> {
    setReloadError(null)
    try {
      const fresh = await openWorkspace(store)
      const reloaded = findArtifact(fresh, artifact.ref)
      if (reloaded === undefined || reloaded.model?.kind !== 'workflow') {
        throw new StudioError('artifact_has_load_error', `${path} no longer loads as a workflow`, path)
      }
      let meta: LoadedEditorMeta | { readFailed: string }
      try {
        meta = await loadEditorMeta(store, reloaded)
      } catch (e) {
        meta = { readFailed: messageOf(e) }
      }
      write(startSession(reloaded, meta, selectionRef.current))
      onWorkspaceChange(() => fresh)
      edited()
    } catch (e) {
      setReloadError(`Couldn’t reload: ${messageOf(e)}`)
    }
  }

  // The state each `saveStepsWith` built its steps from, so `commitSaved` takes exactly what was written as saved.
  const built = useRef(new Map<string, EditorState>())
  const seam: WorkflowEditSeam = {
    ref: artifact.ref,
    lock() {
      holdsRef.current += 1
      setHolds((n) => n + 1)
      let released = false
      return () => {
        if (released) return
        released = true
        holdsRef.current -= 1
        setHolds((n) => n - 1)
      }
    },
    saveStepsWith(nodeId, templateId) {
      const current = latest()
      const state = current.history.present.state
      const matches = state.definition.nodes.flatMap((n, i) => (n.id === nodeId ? [i] : []))
      if (matches.length > 1) {
        throw new StudioError('invalid_value', `Node id "${nodeId}" is used by more than one node; rename one first`)
      }
      if (matches.length === 0) throw new StudioError('invalid_value', `There is no node with id "${nodeId}"`)
      const out = setNodeText(state, matches[0], 'task_template_id', templateId)
      if (!out.ok) throw new StudioError('invalid_value', out.refusal.message)
      built.current.set(`${nodeId}\0${templateId}`, out.state)
      return workflowSaveSteps({
        ref: artifact.ref,
        present: out.state,
        saved: current.saved,
        meta: current.meta,
        layoutSource: current.layoutSource,
        layoutReadError: current.layoutReadError,
        baseEtag: current.baseEtag,
      })
    },
    commitSaved(applied, nodeId, templateId) {
      const key = `${nodeId}\0${templateId}`
      const written = built.current.get(key)
      if (written === undefined) {
        throw new StudioError('invalid_value', `commitSaved was called for "${nodeId}" without saveStepsWith`)
      }
      built.current.delete(key)
      const current = latest()
      const state = current.history.present.state
      // The edit goes onto what the editor holds now, as its own step; anything edited since the steps were built
      // stays unsaved against `written`.
      const index = state.definition.nodes.findIndex((n) => n.id === nodeId)
      const out = index < 0 ? null : setNodeText(state, index, 'task_template_id', templateId)
      const next = out?.ok ? out.state : state
      const kept = selectionRef.current
      write({
        ...current,
        history: breakCoalescing(record(current.history, next, kept, kept)),
        saved: written,
        layoutSource: applied.layouts.get(path) ?? current.layoutSource,
        baseEtag: findArtifact(applied.workspace, artifact.ref)?.source?.etag ?? current.baseEtag,
      })
      setJustSaved(true)
    },
  }

  return {
    state: present,
    pinnedLevel: session.meta.level,
    regionsReadOnly: session.meta.regionsReadOnly === true,
    positionsForView,
    canUndo: canUndo(session.history),
    canRedo: canRedo(session.history),
    dirty,
    saving: locked,
    justSaved,
    saveError,
    problems,
    notes,
    apply,
    undo: () => step(undo),
    redo: () => step(redo),
    save,
    drag,
    discardAndReload,
    reloadError,
    seam,
  }
}
