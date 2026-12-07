import { useEffect, useEffectEvent, useMemo, useState, type ReactNode } from 'react'
import { Callout, Code, Text } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { Artifact, ArtifactRef, WorkflowDefinition } from '@/domain/artifacts/types'
import { loadErrorText, type OpenTarget } from '@/domain/drilldown'
import { nodeTitle } from '@/domain/displayNames'
import { editorMetaPath, loadEditorMeta, type LoadedEditorMeta } from '@/domain/editorMeta'
import { buildReferenceIndex } from '@/domain/references'
import type { ValidationContext } from '@/domain/validation/context'
import { taskScope } from '@/domain/validation/validate'
import { ProblemsPanel } from '@/problems/ProblemsPanel'
import { useProblems } from '@/problems/useProblems'
import type { WorkspaceStore } from '@/domain/storage'
import type { Workspace } from '@/domain/workspace'
import { layoutOrFallback, type Size } from '@/canvas/graph/layout'
import { reconcileShown, type CanvasSelection, type Chosen } from '@/canvas/graph/selection'
import { buildWorkflowGraph, type WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { activateNode } from '@/canvas/activateNode'
import { CanvasShell, ShellContent, ShellHost } from '@/canvas/CanvasShell'
import { blockPanel, useBlocks } from '@/canvas/useBlocks'
import { usePanelTab } from '@/canvas/usePanelTab'
import type { PanelTab, PanelTabId } from '@/ui/SidePanel'
import { CanvasErrorBoundary } from '@/canvas/CanvasErrorBoundary'
import { Inspector } from '@/canvas/Inspector'
import { WorkflowCanvas } from '@/canvas/WorkflowCanvas'
import { WorkflowEditor } from '@/canvas/WorkflowEditor'
import { ArtifactNotices, Notice } from '@/task/ArtifactNotices'
import type { ViewOrigin } from '@/workspace/viewStack'

export interface WorkflowViewProps {
  workspace: Workspace
  store: WorkspaceStore
  artifact: Artifact
  /** With `onSelectionChange`, the view shows this selection instead of keeping its own. */
  selection?: CanvasSelection
  onSelectionChange?: (s: CanvasSelection) => void
  /**
   * Called when a node that leads somewhere is opened, with the node as the origin. Without it the nodes can't be
   * opened and the inspector offers no open actions.
   */
  onOpen?: (t: OpenTarget, from: ViewOrigin | null) => void
  /** Moves focus into the canvas when it first shows. */
  autoFocus?: boolean
  /** The task template whose view shows this workflow; "Used by" leaves it out. */
  shownBy?: ArtifactRef
  /**
   * With it, and a workspace whose format config is usable, the view is an editor; the update it is given turns the
   * workspace as the app holds it into the one after a save. Without it the view is read-only.
   */
  onWorkspaceChange?: (update: (current: Workspace) => Workspace) => void
  /** Moves the roving focus to an element and pans it into view; see `WorkflowCanvasProps`. */
  focusRequest?: Chosen | null
  /** The panel tab shown, with `onTabChange`; the view keeps its own without them. */
  tab?: PanelTabId
  onTabChange?: (tab: PanelTabId) => void
  /** Panel tabs that come before the workflow's own, such as a task's Task tab. */
  extraTabs?: PanelTab[]
  /** The workspace the artifact is in, which keeps this viewer's collapsed regions apart from other workspaces'. */
  workspaceRoot?: string
}

/** The names of the regions that have one, by split id. */
function regionNamesOf(regions: ReadonlyMap<string, { name?: string }>): ReadonlyMap<string, string> {
  const names = new Map<string, string>()
  for (const [split, region] of regions) if (region.name !== undefined) names.set(split, region.name)
  return names
}

const NO_EDITS: never[] = []
const NO_NODES: ReadonlyMap<string, { x: number; y: number }> = new Map()

/** What reading the layout file gave: its content, or why the read failed. */
type LayoutRead = { path: string; loaded: LoadedEditorMeta } | { path: string; readFailed: string }

/** Why the layout file's content wasn't used, when it wasn't. */
function layoutNotice(read: LayoutRead): string | null {
  if ('readFailed' in read) {
    return `${editorMetaPath(read.path) ?? read.path}: ${read.readFailed}. Showing the automatic layout.`
  }
  return read.loaded.error === null ? null : `${read.loaded.error.message}. Showing the automatic layout.`
}

function LoadFailure({ artifact }: { artifact: Artifact }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 py-8">
      <Callout.Root color="red" role="alert">
        <Callout.Icon>
          <ExclamationTriangleIcon />
        </Callout.Icon>
        <Callout.Text>{loadErrorText(artifact) || 'This artifact is not a workflow.'}</Callout.Text>
      </Callout.Root>
      <Text size="2" color="gray">
        <Code variant="ghost">{artifact.path}</Code>
      </Text>
    </div>
  )
}

function LoadedWorkflow(props: WorkflowViewProps & { tab: PanelTabId; onTabChange: (t: PanelTabId) => void }) {
  const {
    workspace,
    store,
    artifact,
    selection: given,
    onSelectionChange,
    onWorkspaceChange,
    tab,
    onTabChange,
    extraTabs = [],
  } = props
  const definition = artifact.model?.kind === 'workflow' ? artifact.model.value : null
  const [read, setRead] = useState<LayoutRead | null>(null)
  const [own, setOwn] = useState<CanvasSelection>(null)
  const controlled = onSelectionChange !== undefined
  const raw = controlled ? (given ?? null) : own
  const setRaw = controlled
    ? onSelectionChange
    : (next: CanvasSelection) => {
        setOwn(next)
        if (next !== null) onTabChange(tab === 'problems' ? tab : 'selection')
      }
  const path = artifact.path
  const etag = artifact.source?.etag ?? ''

  const readLayout = useEffectEvent(() => loadEditorMeta(store, artifact))
  useEffect(() => {
    let cancelled = false
    readLayout().then(
      (loaded) => {
        if (!cancelled) setRead({ path, loaded })
      },
      (error: unknown) => {
        if (!cancelled) setRead({ path, readFailed: error instanceof Error ? error.message : String(error) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [store, path, etag])

  const ready = read?.path === path ? read : null
  const loaded = ready && 'loaded' in ready ? ready.loaded : null
  const meta = loaded !== null && loaded.error === null ? loaded.meta : null
  const graph = useMemo(() => (definition ? buildWorkflowGraph(definition) : null), [definition])
  const readNotice = ready ? layoutNotice(ready) : null
  const formatError = onWorkspaceChange !== undefined ? workspace.format.error : null
  const editable = onWorkspaceChange !== undefined && formatError === null
  const warnings = loaded !== null && loaded.error === null ? loaded.warnings : []

  if (!definition || !graph) return <LoadFailure artifact={artifact} />
  const shell = (view: ReactNode) => (
    <ShellHost
      loading={
        <div className="p-6">
          <Text color="gray">Loading layout…</Text>
        </div>
      }
      tabs={extraTabs}
      tab={tab}
      onTabChange={onTabChange}
    >
      {view}
    </ShellHost>
  )
  if (!ready) return shell(null)
  const notices: ReactNode =
    readNotice !== null || formatError !== null || artifact.warnings.length > 0 || warnings.length > 0 ? (
      <div className="flex flex-col gap-2 border-b border-(--gray-a4) px-4 py-2">
        {formatError !== null && (
          <Notice color="amber" icon="info">
            {`Editing is off: ${formatError.message}`}
          </Notice>
        )}
        {readNotice !== null && (
          <Notice color="amber" icon="info">
            {readNotice}
          </Notice>
        )}
        {warnings.map((warning) => (
          <Notice key={warning} color="amber" icon="info">
            {warning}
          </Notice>
        ))}
        <ArtifactNotices artifact={artifact} />
      </div>
    ) : null
  if (editable) {
    return shell(
      <WorkflowEditor
        workspace={workspace}
        store={store}
        artifact={artifact}
        loaded={'loaded' in ready ? ready.loaded : { readFailed: ready.readFailed }}
        selection={raw}
        onSelectionChange={setRaw}
        onWorkspaceChange={onWorkspaceChange}
        onOpen={props.onOpen}
        autoFocus={props.autoFocus}
        shownBy={props.shownBy}
        header={notices}
        focusRequest={props.focusRequest}
        tab={tab}
        onTabChange={onTabChange}
        extraTabs={extraTabs}
        workspaceRoot={props.workspaceRoot}
      />,
    )
  }
  return shell(
    <ReadOnlyWorkflow
      {...props}
      definition={definition}
      graph={graph}
      stored={meta?.nodes ?? NO_NODES}
      names={meta?.regions ? regionNamesOf(meta.regions) : undefined}
      pin={meta?.level}
      selection={reconcileShown(graph, raw)}
      onSelect={setRaw}
      notices={notices}
      tab={tab}
      onTabChange={onTabChange}
    />,
  )
}

/** A workflow that can't be edited: its canvas, with the inspector in the side panel. */
function ReadOnlyWorkflow({
  workspace,
  artifact,
  definition,
  graph,
  stored,
  names,
  pin,
  selection,
  onSelect,
  onOpen,
  autoFocus,
  shownBy,
  focusRequest,
  notices,
  tab,
  onTabChange,
  extraTabs = [],
  workspaceRoot = '',
}: WorkflowViewProps & {
  definition: WorkflowDefinition
  graph: WorkflowGraph
  stored: ReadonlyMap<string, { x: number; y: number }>
  names: ReadonlyMap<string, string> | undefined
  pin: 'macro' | 'task' | undefined
  selection: CanvasSelection
  onSelect: (s: CanvasSelection) => void
  notices: ReactNode
  tab: PanelTabId
  onTabChange: (t: PanelTabId) => void
}) {
  const path = artifact.path
  const index = useMemo(
    () => buildReferenceIndex(workspace, new Map<string, 'macro' | 'task'>(pin ? [[path, pin]] : [])),
    [workspace, pin, path],
  )
  const titles = useMemo(
    () => new Map(graph.nodes.map((n) => [n.index, nodeTitle(workspace, index, artifact, n.index)])),
    [graph, workspace, index, artifact],
  )
  const [canvasSize, setCanvasSize] = useState<Size | null>(null)
  const blocks = useBlocks(graph, definition, workspaceRoot, path, titles, names, canvasSize)
  const placed = useMemo(() => layoutOrFallback(graph, stored, blocks.collapse), [graph, stored, blocks.collapse])
  const pins = useMemo(() => new Map<string, 'macro' | 'task'>(pin ? [[path, pin]] : []), [pin, path])
  const scope = useMemo(
    () => (shownBy === undefined ? [artifact.ref] : (ctx: ValidationContext) => taskScope(ctx, shownBy)),
    [artifact.ref, shownBy],
  )
  const found = useProblems({ workspace, pins, edits: NO_EDITS, scope, workflow: artifact.ref, graph })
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
                failure={found.failure}
                onActivate={(problem) => {
                  const target = problem.nodeIndex !== undefined ? graph.nodeAt(problem.nodeIndex) : undefined
                  if (target !== undefined) onSelect({ element: 'node', index: target.index, id: target.id })
                  else if (problem.edgeIndex !== undefined) {
                    const e = graph.edgeAt(problem.edgeIndex) ?? graph.danglingAt(problem.edgeIndex)
                    if (e !== undefined) onSelect({ element: 'edge', index: e.index, id: e.id })
                  }
                }}
              />
            ),
          },
        ]
      : []
  const activate = onOpen ? (chosen: Chosen) => activateNode(workspace, index, artifact, chosen, onOpen) : undefined
  const regionAt = (nodeIndex: number) => blockPanel(blocks, nodeIndex, titles, toggleBlock)
  /** A node a region is about to hide can't stay selected, so the inspector goes back to the workflow; the tab stays. */
  const clearSelectionIn = (members: readonly number[]) => {
    if (selection?.element !== 'node' || !members.includes(selection.index)) return
    onSelect(null)
    onTabChange(tab)
  }
  const toggleBlock = (block: number) => {
    if (!blocks.collapsed.has(block)) clearSelectionIn(blocks.blocks[block].members)
    blocks.toggle(block)
  }
  const toggleBox = (entry: number) => {
    const block = blocks.blockAt(entry)
    if (block !== null) toggleBlock(block.id)
  }
  const collapseAll = () => {
    clearSelectionIn(blocks.regionMembers)
    blocks.collapseRegions()
  }
  const overview = () => clearSelectionIn(blocks.overview())
  const failure = placed.failure
  const allNotices =
    failure === null ? (
      notices
    ) : (
      <>
        {notices}
        <div className="border-b border-(--gray-a4) px-4 py-2">
          <Notice color="amber" icon="info">
            {`Couldn’t place the nodes from the layout file: ${failure}. Showing the automatic layout.`}
          </Notice>
        </div>
      </>
    )
  return (
    <ShellContent
      parts={{
        notices: allNotices,
        canvas: (
          <CanvasErrorBoundary resetKey={graph}>
            <WorkflowCanvas
              graph={graph}
              layout={placed.layout}
              selection={selection}
              onSelect={onSelect}
              onActivate={activate}
              autoFocus={autoFocus}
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
            />
          </CanvasErrorBoundary>
        ),
        tabs: [
          ...extraTabs,
          {
            id: 'selection',
            label: 'Selection',
            content: (
              <Inspector
                workspace={workspace}
                artifact={artifact}
                definition={definition}
                graph={graph}
                index={index}
                selection={selection}
                onSelect={onSelect}
                onOpen={onOpen}
                shownBy={shownBy}
                titles={titles}
                regionAt={regionAt}
              />
            ),
          },
          ...problemsTab,
        ],
      }}
    />
  )
}

/**
 * A workflow as a canvas with the side panel beside it: an editor when `onWorkspaceChange` is given, else read-only.
 * Without a panel tab to show, as when the workflow fails to load, there is no panel.
 */
export function WorkflowView(props: WorkflowViewProps) {
  const [tab, setTab] = usePanelTab(props.tab, props.onTabChange, props.extraTabs?.[0]?.id ?? 'selection')
  if (props.artifact.loadError || props.artifact.model?.kind !== 'workflow') {
    return (
      <CanvasShell
        canvas={<LoadFailure artifact={props.artifact} />}
        tabs={props.extraTabs ?? []}
        tab={tab}
        onTabChange={setTab}
      />
    )
  }
  return <LoadedWorkflow {...props} tab={tab} onTabChange={setTab} />
}
