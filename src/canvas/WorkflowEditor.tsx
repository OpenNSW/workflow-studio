import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import { nodeDrill, type OpenTarget } from '@/domain/drilldown'
import type { LoadedEditorMeta } from '@/domain/editorMeta'
import { buildReferenceIndex } from '@/domain/references'
import type { SaveProblem } from '@/domain/saveCheck'
import type { WorkspaceStore } from '@/domain/storage'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { addNode, connect, deleteEdge, deleteNode, moveNode } from '@/domain/workflowEdit/ops'
import { paletteFor, templateChoices, type PaletteEntry } from '@/domain/workflowEdit/palette'
import { previewWorkspace, selectionForPointer, type Centre } from '@/domain/workflowEdit/state'
import { commandKeyAction, isTextEntry, type EditKeyAction } from '@/canvas/graph/editKeys'
import { layoutWorkflow, type WorkflowLayout } from '@/canvas/graph/layout'
import { freeSpot, snapAway } from '@/canvas/graph/placement'
import { focusOrder, reconcileSelection, type CanvasSelection, type Chosen } from '@/canvas/graph/selection'
import { buildWorkflowGraph, type NodeKind, type WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { CanvasErrorBoundary } from '@/canvas/CanvasErrorBoundary'
import { EditToolbar } from '@/canvas/EditToolbar'
import { Inspector, type InspectorEditApi } from '@/canvas/Inspector'
import { Palette } from '@/canvas/Palette'
import { SaveErrorNotice } from '@/canvas/SaveErrorNotice'
import { SaveProblems } from '@/canvas/SaveProblems'
import { WorkflowCanvas, type CanvasEditHandlers } from '@/canvas/WorkflowCanvas'
import { useWorkflowEditor } from '@/canvas/useWorkflowEditor'
import { FieldCommitContext, type FieldCommitApi, type Refusal } from '@/ui/fieldCommitContext'
import type { ViewOrigin } from '@/workspace/viewStack'

export interface WorkflowEditorProps {
  workspace: Workspace
  store: WorkspaceStore
  artifact: Artifact
  loaded: LoadedEditorMeta | { readFailed: string }
  selection: CanvasSelection
  onSelectionChange: (s: CanvasSelection) => void
  onWorkspaceChange: (update: (current: Workspace) => Workspace) => void
  onOpen?: (t: OpenTarget, from: ViewOrigin | null) => void
  autoFocus?: boolean
  shownBy?: ArtifactRef
  /** Notices shown above the toolbar. */
  header?: ReactNode
  /** Moves the roving focus to an element and pans it into view; see `WorkflowCanvasProps`. */
  focusRequest?: Chosen | null
}

// TODO(#21): the "layout, else automatic layout" rule is also in WorkflowView and useWorkflowEditor — one
// `layoutOrFallback(graph, positions)` beside `layoutWorkflow` that all three call.
function placeNodes(graph: WorkflowGraph, positions: ReadonlyMap<string, { x: number; y: number }>) {
  try {
    return { layout: layoutWorkflow(graph, positions), failure: null }
  } catch (error) {
    // A layout the router can't handle must not take the canvas down.
    return { layout: layoutWorkflow(graph), failure: error instanceof Error ? error.message : String(error) }
  }
}

/** The element to focus after `element` at `index` was deleted: the one that now holds its place, else any. */
function neighbour(before: WorkflowGraph, after: WorkflowGraph, element: Chosen['element'], index: number) {
  const same = (g: WorkflowGraph) => focusOrder(g).filter((o) => o.element === element)
  const at = same(before).findIndex((o) => o.index === index)
  const left = same(after)
  return left[Math.min(Math.max(at, 0), left.length - 1)] ?? focusOrder(after)[0] ?? null
}

/**
 * A workflow as a canvas you edit: a toolbar, a palette, the canvas and an inspector with fields. The editing state
 * lives in a session kept per workflow path, so leaving the screen and coming back finds the edits and the undo history.
 */
export function WorkflowEditor({
  workspace,
  store,
  artifact,
  loaded,
  selection: given,
  onSelectionChange,
  onWorkspaceChange,
  onOpen,
  autoFocus,
  shownBy,
  header,
  focusRequest: requested,
}: WorkflowEditorProps) {
  const editor = useWorkflowEditor({
    workspace,
    store,
    artifact,
    loaded,
    selection: given,
    onSelectionChange,
    onWorkspaceChange,
  })
  const { state } = editor
  const path = artifact.path
  const graph = useMemo(() => buildWorkflowGraph(state.definition), [state.definition])
  const placed = useMemo(() => placeNodes(graph, editor.positionsForView), [graph, editor.positionsForView])
  const layout: WorkflowLayout = placed.layout
  const selection = reconcileSelection(graph, given)
  // The editor asks for focus itself after an add, a delete or a problem; a request from the caller replaces it.
  const [focusRequest, setFocusRequest] = useState<Chosen | null>(requested ?? null)
  const [seenRequest, setSeenRequest] = useState(requested)
  if (requested !== seenRequest) {
    setSeenRequest(requested)
    setFocusRequest(requested ?? null)
  }

  const preview = useMemo(
    () => previewWorkspace(workspace, artifact.ref, state.definition),
    [workspace, artifact.ref, state.definition],
  )
  const pins = useMemo(
    () => new Map<string, 'macro' | 'task'>(editor.pinnedLevel ? [[path, editor.pinnedLevel]] : []),
    [editor.pinnedLevel, path],
  )
  // TODO(#21): this rebuilds the index over every bundle for each edit; patch the one workflow's references instead.
  const index = useMemo(() => buildReferenceIndex(preview, pins), [preview, pins])
  const level = index.levelOf(artifact.ref).level
  const shown = findArtifact(preview, artifact.ref) ?? artifact
  const groups = useMemo(
    () => paletteFor(workspace, artifact.ref.bundle, level),
    [workspace, artifact.ref.bundle, level],
  )
  const choices = useMemo(
    () => templateChoices(workspace, artifact.ref.bundle, level),
    [workspace, artifact.ref.bundle, level],
  )
  const nodeIds = useMemo(
    () => state.definition.nodes.map((n) => n.id).filter((id) => typeof id === 'string' && id !== ''),
    [state.definition.nodes],
  )

  const commit = useRef<(() => Refusal | null) | null>(null)
  const [hasDraft, setHasDraft] = useState(false)
  const [draftPending, setDraftPending] = useState(false)
  const [draftRefusal, setDraftRefusal] = useState<string | null>(null)
  const commitApi = useMemo<FieldCommitApi>(
    () => ({
      register: (fn, refused) => {
        commit.current = fn
        setHasDraft(fn !== null)
        setDraftPending(fn !== null && refused !== true)
      },
    }),
    [],
  )
  const saveNow = useRef(() => {})
  useEffect(() => {
    // The focused field commits first, so Save writes what is on screen; a draft that is refused stops the save.
    saveNow.current = () => {
      if (editor.saving) return
      const refused = commit.current?.() ?? null
      if (refused !== null) {
        setDraftRefusal(`Not saved: ${refused.message}`)
        return
      }
      setDraftRefusal(null)
      settleMoves()
      void editor.save()
    }
  })
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (commandKeyAction(event) !== 'save') return
      event.preventDefault()
      saveNow.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Undo and redo end an Alt+arrow run: the run's end-of-run snap must not record a move the user didn't make.
  function undo(): void {
    moving.current = null
    editor.undo()
  }
  function redo(): void {
    moving.current = null
    editor.redo()
  }

  function onRootKeyDown(event: KeyboardEvent<HTMLElement>): void {
    const action = commandKeyAction(event.nativeEvent)
    if ((action !== 'undo' && action !== 'redo') || isTextEntry(event.target)) return
    event.preventDefault()
    if (action === 'undo') undo()
    else redo()
  }

  function place(entry: PaletteEntry, at?: Centre): void {
    const kind = entry.spec.type as NodeKind
    const near = selection?.element === 'node' ? (layout.byIndex.get(selection.index) ?? null) : null
    const centre = at ? snapAway(layout, kind, null, at) : freeSpot(layout, kind, near)
    let added: CanvasSelection = null
    editor.apply((s) => {
      const out = addNode(s, entry.spec, centre)
      if (out.ok) added = out.selection
      return out
    })
    if (added !== null) setFocusRequest(added)
  }

  function remove(element: Chosen['element'], at: number): void {
    let next: WorkflowGraph | null = null
    editor.apply((s) => {
      const out = element === 'node' ? deleteNode(s, at) : deleteEdge(s, at)
      if (out.ok) next = buildWorkflowGraph(out.state.definition)
      return out
    })
    if (next !== null) setFocusRequest(neighbour(graph, next, element, at))
  }

  // The node an Alt+arrow run is moving; when the run ends it is moved clear of its neighbours, as a drop is.
  const moving = useRef<string | null>(null)
  function settleMoves(stillOn: CanvasSelection = null): void {
    const id = moving.current
    // Selecting the node being moved is part of the run, not its end.
    if (id === null || (stillOn?.element === 'node' && stillOn.id === id)) return
    moving.current = null
    const at = state.positions.get(id)
    const i = state.definition.nodes.findIndex((n) => n.id === id)
    const kind = graph.nodeAt(i)?.kind
    if (at === undefined || kind === undefined) return
    const snapped = snapAway(layout, kind, i, at)
    if (snapped.x !== at.x || snapped.y !== at.y) editor.apply((s) => moveNode(s, i, snapped))
  }
  // A click on another element ends the run.
  const settle = useRef<(on: CanvasSelection) => void>(settleMoves)
  useEffect(() => {
    settle.current = settleMoves
  })
  useEffect(() => {
    settle.current(given)
  }, [given])

  function onEditKey(action: EditKeyAction, target: Chosen): void {
    if (action.kind === 'delete') {
      remove(target.element, target.index)
      return
    }
    if (target.element !== 'node') return
    const at = state.positions.get(target.id)
    if (at === undefined) return
    moving.current = target.id
    editor.apply(
      (s) => moveNode(s, target.index, { x: at.x + action.dx, y: at.y + action.dy }),
      `move:${target.index}:${target.id}`,
    )
  }

  const edit: CanvasEditHandlers = {
    onDrag: (i, centre) => editor.drag(i, centre),
    onDragEnd: (i, centre) => {
      const kind = graph.nodeAt(i)?.kind ?? 'unknown'
      editor.drag(i, null)
      editor.apply((s) => moveNode(s, i, snapAway(layout, kind, i, centre)))
    },
    onConnect: (source, target) => {
      const targetId = graph.nodeAt(target)?.id
      if (targetId !== undefined) editor.apply((s) => connect(s, source, targetId))
    },
    onEditKey,
    onPaletteDrop: (key, centre) => {
      const entry = groups.flatMap((g) => g.entries).find((e) => e.key === key)
      if (entry !== undefined) place(entry, centre)
    },
  }
  const inspectorEdit: InspectorEditApi = {
    apply: (op) => editor.apply(op),
    remove,
    templateChoices: choices,
    nodeIds,
    seam: editor.seam,
  }

  // TODO(#21): the same node-activation handler is in WorkflowView — one shared function for both.
  const activate = onOpen
    ? (chosen: Chosen) => {
        if (chosen.element !== 'node') return
        const drill = nodeDrill(preview, index, shown, chosen.index)
        if ((drill.kind === 'task' || drill.kind === 'workflow') && drill.open !== null) {
          onOpen(drill.open, { workflow: artifact.ref, nodeId: chosen.id })
        }
      }
    : undefined

  function showProblem(problem: SaveProblem): void {
    const target = selectionForPointer(state.definition, problem.pointer)
    if (target === null) return
    onSelectionChange(target)
    setFocusRequest(target)
  }

  return (
    <FieldCommitContext.Provider value={commitApi}>
      <div className="flex h-full min-h-0 flex-col" onKeyDown={onRootKeyDown}>
        {header}
        {placed.failure !== null && (
          <p className="m-0 border-b border-(--gray-a4) px-4 py-2 text-(length:--font-size-1) text-(--amber-11)">
            Couldn’t route the edges from the layout: {placed.failure}. Showing the automatic layout.
          </p>
        )}
        <EditToolbar
          canUndo={editor.canUndo && !editor.saving}
          canRedo={editor.canRedo && !editor.saving}
          dirty={editor.dirty}
          canSave={editor.dirty || draftPending}
          saving={editor.saving}
          justSaved={editor.justSaved}
          problemCount={editor.problems.length}
          onUndo={undo}
          onRedo={redo}
          onSave={() => saveNow.current()}
        />
        {draftRefusal !== null && hasDraft && (
          <p
            role="alert"
            className="m-0 border-b border-(--gray-a5) px-4 py-2 text-(length:--font-size-2) text-(--red-11)"
          >
            {draftRefusal}
          </p>
        )}
        <SaveProblems blocking={editor.problems} notes={editor.notes} path={path} onShow={showProblem} />
        <SaveErrorNotice
          saveError={editor.saveError}
          reloadError={editor.reloadError}
          onCopy={() => navigator.clipboard.writeText(JSON.stringify(state.definition, null, 2))}
          onDiscard={() => void editor.discardAndReload()}
          onReplaceLayout={() => void editor.save({ overwriteInvalidLayout: true })}
        />
        {/* TODO(#21): this canvas + right-panel shell is also in WorkflowView — one shell with toolbar, canvas and panel slots. */}
        <div className="flex min-h-0 flex-1">
          <div className="min-w-0 flex-1">
            <CanvasErrorBoundary resetKey={graph}>
              <WorkflowCanvas
                graph={graph}
                layout={layout}
                selection={selection}
                onSelect={onSelectionChange}
                onActivate={activate}
                autoFocus={autoFocus}
                edit={editor.saving ? undefined : edit}
                focusRequest={focusRequest}
              />
            </CanvasErrorBoundary>
          </div>
          {/* While a save runs the panel is inert: no field, button or palette entry takes input. */}
          <div
            inert={editor.saving}
            className="flex w-96 max-w-[45%] shrink-0 flex-col overflow-y-auto border-l border-(--gray-a5) bg-(--color-panel-solid)"
          >
            <Palette groups={groups} onAdd={(entry) => place(entry)} />
            <Inspector
              className="w-full"
              workspace={preview}
              artifact={shown}
              definition={state.definition}
              graph={graph}
              index={index}
              selection={selection}
              onSelect={onSelectionChange}
              onOpen={onOpen}
              shownBy={shownBy}
              edit={inspectorEdit}
            />
          </div>
        </div>
      </div>
    </FieldCommitContext.Provider>
  )
}
