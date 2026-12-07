import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import type { OpenTarget } from '@/domain/drilldown'
import { nodeTitle } from '@/domain/displayNames'
import type { LoadedEditorMeta } from '@/domain/editorMeta'
import { buildReferenceIndex } from '@/domain/references'
import type { ValidationContext } from '@/domain/validation/context'
import type { WorkspaceStore } from '@/domain/storage'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { addNode, connect, deleteEdge, deleteNode, moveNode } from '@/domain/workflowEdit/ops'
import { paletteFor, templateChoices, type PaletteEntry } from '@/domain/workflowEdit/palette'
import { previewWorkspace, selectionForPointer, type Centre } from '@/domain/workflowEdit/state'
import type { SaveProblem } from '@/domain/saveCheck'
import type { ArtifactEdit } from '@/domain/validation/overlay'
import type { Problem } from '@/domain/validation/problem'
import { taskScope } from '@/domain/validation/validate'
import { commandKeyAction, isTextEntry, type EditKeyAction } from '@/canvas/graph/editKeys'
import { layoutOrFallback, type Size, type WorkflowLayout } from '@/canvas/graph/layout'
import { freeSpot, snapAway } from '@/canvas/graph/placement'
import {
  focusOrder,
  reconcileShown,
  type CanvasSelection,
  type Chosen,
  type ElementKey,
} from '@/canvas/graph/selection'
import { buildWorkflowGraph, type NodeKind, type WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { activateNode } from '@/canvas/activateNode'
import { CanvasErrorBoundary } from '@/canvas/CanvasErrorBoundary'
import { ShellContent } from '@/canvas/CanvasShell'
import { EditToolbar } from '@/canvas/EditToolbar'
import { Inspector, type InspectorEditApi } from '@/canvas/Inspector'
import { Button, Text } from '@radix-ui/themes'
import { Palette } from '@/canvas/Palette'
import { SaveErrorNotice } from '@/canvas/SaveErrorNotice'
import { ProblemsButton } from '@/problems/ProblemsButton'
import { ProblemsPanel } from '@/problems/ProblemsPanel'
import { RefusalNotice } from '@/problems/RefusalNotice'
import { focusProblemField } from '@/problems/focusProblemField'
import { useProblems } from '@/problems/useProblems'
import { WorkflowCanvas, type CanvasEditHandlers } from '@/canvas/WorkflowCanvas'
import { blockPanel, useBlocks } from '@/canvas/useBlocks'
import { REGION_SCALE, REGION_TONE } from '@/canvas/regionStyle'
import { useWorkflowEditor } from '@/canvas/useWorkflowEditor'
import type { FieldCommitApi, Refusal } from '@/ui/fieldCommitContext'
import type { PanelTab, PanelTabId } from '@/ui/SidePanel'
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
  tab: PanelTabId
  onTabChange: (tab: PanelTabId) => void
  /** Panel tabs that come before Selection and Add, such as a task's Task tab. */
  extraTabs?: PanelTab[]
  /** The workspace the artifact is in, which keeps this viewer's collapsed regions apart from other workspaces'. */
  workspaceRoot?: string
}

const GEOMETRY_HINT = 'Expand all regions to move or add nodes'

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
  tab,
  onTabChange,
  extraTabs = [],
  workspaceRoot = '',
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
  const selection = reconcileShown(graph, given)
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
  // A full rebuild over the whole one-trade-artifacts corpus (6 bundles) takes about 4.4 ms of CPU time (median of 20 runs), and
  // re-checking the largest workflow after an edit about 27 ms, so each edit rebuilds the index instead of patching it.
  const index = useMemo(() => buildReferenceIndex(preview, pins), [preview, pins])
  const level = index.levelOf(artifact.ref).level
  const edits = useMemo<ArtifactEdit[]>(
    () => [{ ref: artifact.ref, value: state.definition }],
    [artifact.ref, state.definition],
  )
  const scope = useMemo(
    () => (shownBy === undefined ? [artifact.ref] : (ctx: ValidationContext) => taskScope(ctx, shownBy)),
    [artifact.ref, shownBy],
  )
  const found = useProblems({ workspace, pins, edits, scope, workflow: artifact.ref, graph })
  const [highlight, setHighlight] = useState<SaveProblem | null>(null)
  const [note, setNote] = useState<string | null>(null)
  // A note about a problem in another file goes when the problems it was about change.
  const [seenProblems, setSeenProblems] = useState(found.problems)
  if (found.problems !== seenProblems) {
    setSeenProblems(found.problems)
    setNote(null)
  }
  // A refused save shows the Problems tab on the first problem that stopped it.
  const [seenRefusal, setSeenRefusal] = useState(editor.problems)
  if (editor.problems !== seenRefusal) {
    setSeenRefusal(editor.problems)
    if (editor.problems.length > 0) {
      setHighlight(editor.problems[0])
      onTabChange('problems')
    }
  }
  const shown = findArtifact(preview, artifact.ref) ?? artifact
  const titles = useMemo(
    () => new Map(graph.nodes.map((n) => [n.index, nodeTitle(preview, index, shown, n.index)])),
    [graph, preview, index, shown],
  )
  const [canvasSize, setCanvasSize] = useState<Size | null>(null)
  const blocks = useBlocks(graph, state.definition, workspaceRoot, path, titles, state.regionNames, canvasSize)
  const placed = useMemo(
    () => layoutOrFallback(graph, editor.positionsForView, blocks.collapse),
    [graph, editor.positionsForView, blocks.collapse],
  )
  const layout: WorkflowLayout = placed.layout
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
    if (layout.collapsedView) return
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
    // A collapsed view is laid out afresh, so a node's stored place can't be snapped against it.
    if (layout.collapsedView) return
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

  /** Ends an Alt+arrow run against the layout it was made in, before a collapse changes the layout. */
  function endMoveRun(): void {
    settleMoves()
    moving.current = null
  }
  /** A node a region is about to hide can't stay selected, so the inspector goes back to the workflow; the tab stays. */
  function clearSelectionIn(members: readonly number[]): void {
    if (selection?.element !== 'node' || !members.includes(selection.index)) return
    onSelectionChange(null)
    onTabChange(tab)
  }
  function toggleBlock(block: number): void {
    endMoveRun()
    if (!blocks.collapsed.has(block)) clearSelectionIn(blocks.blocks[block].members)
    blocks.toggle(block)
  }
  function toggleBox(entry: number): void {
    const block = blocks.blockAt(entry)
    if (block !== null) toggleBlock(block.id)
  }
  function collapseAll(): void {
    endMoveRun()
    clearSelectionIn(blocks.regionMembers)
    blocks.collapseRegions()
  }
  function overview(): void {
    endMoveRun()
    clearSelectionIn(blocks.overview())
  }

  function onEditKey(action: EditKeyAction, target: Chosen): void {
    if (action.kind === 'delete') {
      remove(target.element, target.index)
      return
    }
    if (target.element !== 'node' || layout.collapsedView) return
    const at = state.positions.get(target.id)
    if (at === undefined) return
    moving.current = target.id
    editor.apply(
      (s) => moveNode(s, target.index, { x: at.x + action.dx, y: at.y + action.dy }),
      `move:${target.index}:${target.id}`,
    )
  }

  const edit: CanvasEditHandlers = {
    onDrag: (i, centre) => {
      if (!layout.collapsedView) editor.drag(i, centre)
    },
    onDragEnd: (i, centre) => {
      if (layout.collapsedView) return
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
  // What a collapsed region hides can't be deleted from the inspector.
  const hidden = useMemo(() => {
    const keys = new Set<ElementKey>()
    for (const i of layout.hidden) keys.add(`n${i}`)
    if (layout.collapsedView) for (const e of graph.edges) if (!layout.routes.has(e.index)) keys.add(`e${e.index}`)
    return keys
  }, [layout, graph])
  const inspectorEdit: InspectorEditApi = {
    apply: (op) => editor.apply(op),
    remove,
    templateChoices: choices,
    nodeIds,
    hidden,
    regionsReadOnly: editor.regionsReadOnly,
    seam: editor.seam,
    path,
    create: { workspace, store, onWorkspaceChange },
  }

  const activate = onOpen ? (chosen: Chosen) => activateNode(preview, index, shown, chosen, onOpen) : undefined
  const regionAt = (nodeIndex: number) => blockPanel(blocks, nodeIndex, titles, toggleBlock)

  /** The element a problem in this workflow is at: its node or edge, else the entry its pointer names. */
  function elementOf(problem: Problem): Chosen | null {
    if (problem.nodeIndex !== undefined) {
      const n = graph.nodeAt(problem.nodeIndex)
      if (n !== undefined) return { element: 'node', index: n.index, id: n.id }
    }
    if (problem.edgeIndex !== undefined) {
      const e = graph.edgeAt(problem.edgeIndex) ?? graph.danglingAt(problem.edgeIndex)
      if (e !== undefined) return { element: 'edge', index: e.index, id: e.id }
    }
    return selectionForPointer(state.definition, problem.pointer)
  }

  /** Goes to where a problem is: its element on the canvas, else its field; the Problems tab stays for an element. */
  function activateProblem(problem: Problem): void {
    if (problem.path !== path) {
      setNote(`That problem is in ${problem.path}, not in this workflow. Open that file to fix it.`)
      return
    }
    setNote(null)
    const target = elementOf(problem)
    if (target !== null) {
      onSelectionChange(target)
      setFocusRequest(target)
      return
    }
    onSelectionChange(null)
    onTabChange('selection')
    window.setTimeout(() => focusProblemField(document, problem), 0)
  }

  const notices = (
    <>
      {header}
      {placed.failure !== null && (
        <p className="m-0 border-b border-(--gray-a4) px-4 py-2 text-(length:--font-size-1) text-(--amber-11)">
          Couldn’t route the edges from the layout: {placed.failure}. Showing the automatic layout.
        </p>
      )}
    </>
  )
  const toolbar = (
    <>
      <EditToolbar
        canUndo={editor.canUndo && !editor.saving}
        canRedo={editor.canRedo && !editor.saving}
        dirty={editor.dirty}
        canSave={editor.dirty || draftPending}
        saving={editor.saving}
        justSaved={editor.justSaved}
        problemCount={editor.problems.length}
        problems={
          <ProblemsButton
            counts={found.counts}
            expanded={tab === 'problems'}
            onToggle={() => onTabChange(tab === 'problems' ? 'selection' : 'problems')}
          />
        }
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
      <RefusalNotice problems={editor.problems} onShow={() => onTabChange('problems')} />
      <SaveErrorNotice
        saveError={editor.saveError}
        reloadError={editor.reloadError}
        onCopy={() => navigator.clipboard.writeText(JSON.stringify(state.definition, null, 2))}
        onDiscard={() => void editor.discardAndReload()}
        onReplaceLayout={() => void editor.save({ overwriteInvalidLayout: true })}
      />
    </>
  )
  // The Problems tab shows while there is something to list, and while it is the tab in view.
  const problemsTab: PanelTab[] =
    found.counts.errors + found.counts.warnings > 0 || tab === 'problems'
      ? [
          {
            id: 'problems',
            label: 'Problems',
            count: found.counts.errors,
            content: (
              <ProblemsPanel
                problems={found.problems}
                highlight={highlight}
                failure={found.failure}
                note={note}
                onActivate={activateProblem}
              />
            ),
          },
        ]
      : []
  const tabs: PanelTab[] = [
    ...extraTabs,
    {
      id: 'selection',
      label: 'Selection',
      content: (
        <Inspector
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
          titles={titles}
          regionAt={regionAt}
        />
      ),
    },
    ...problemsTab,
    {
      id: 'add',
      label: 'Add',
      content: (
        <>
          {layout.collapsedView && (
            <div className={`m-3 flex flex-col items-start gap-2 rounded-(--radius-3) ${REGION_TONE.notice} p-3`}>
              <Text size="2" color={REGION_SCALE}>
                {GEOMETRY_HINT}
              </Text>
              <Button size="1" variant="soft" color={REGION_SCALE} onClick={() => blocks.expandAll()}>
                Expand all regions
              </Button>
            </div>
          )}
          <Palette groups={groups} onAdd={(entry) => place(entry)} disabled={layout.collapsedView} />
        </>
      ),
    },
  ]

  return (
    <ShellContent
      parts={{
        notices,
        toolbar,
        canvas: (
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
              titles={titles}
              regions={blocks.labels}
              markers={found.markers}
              onExpandRegion={toggleBox}
              onCollapseAll={collapseAll}
              canCollapseRegions={blocks.blocks.some((b) => b.region !== null && !blocks.collapsed.has(b.id))}
              onExpandAll={blocks.expandAll}
              onOverview={blocks.atOverview || !blocks.hasOverview ? undefined : overview}
              onViewportSize={setCanvasSize}
              holdOpening={canvasSize === null}
              overview={blocks.atOverview && blocks.hasOverview}
              onReveal={blocks.reveal}
              geometryHint={GEOMETRY_HINT}
            />
          </CanvasErrorBoundary>
        ),
        tabs,
        panelInert: editor.saving,
        commit: commitApi,
        onKeyDown: onRootKeyDown,
      }}
    />
  )
}
