import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { Callout, Code, Text } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import { loadErrorText, nodeDrill, type OpenTarget } from '@/domain/drilldown'
import { editorMetaPath, loadEditorMeta, type LoadedEditorMeta } from '@/domain/editorMeta'
import { buildReferenceIndex } from '@/domain/references'
import type { WorkspaceStore } from '@/domain/storage'
import type { Workspace } from '@/domain/workspace'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { reconcileSelection, type CanvasSelection, type Chosen } from '@/canvas/graph/selection'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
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
}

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

function LoadedWorkflow({
  workspace,
  store,
  artifact,
  selection: given,
  onSelectionChange,
  onOpen,
  autoFocus,
  shownBy,
  onWorkspaceChange,
  focusRequest,
}: WorkflowViewProps) {
  const definition = artifact.model?.kind === 'workflow' ? artifact.model.value : null
  const [read, setRead] = useState<LayoutRead | null>(null)
  const [own, setOwn] = useState<CanvasSelection>(null)
  const controlled = onSelectionChange !== undefined
  const raw = controlled ? (given ?? null) : own
  const setRaw = controlled ? onSelectionChange : setOwn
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
  const meta = ready && 'loaded' in ready && ready.loaded.error === null ? ready.loaded.meta : null
  const graph = useMemo(() => (definition ? buildWorkflowGraph(definition) : null), [definition])
  const nodes = meta?.nodes
  const placed = useMemo(() => {
    if (!graph || !ready) return null
    // TODO(#21): this layout fallback is also in WorkflowEditor and useWorkflowEditor — one `layoutOrFallback`.
    try {
      return { layout: layoutWorkflow(graph, nodes), failure: null }
    } catch (error) {
      // A stored layout the router can't handle must not take the screen down.
      return { layout: layoutWorkflow(graph), failure: error instanceof Error ? error.message : String(error) }
    }
  }, [graph, ready, nodes])
  const layout = placed?.layout ?? null
  const readNotice = ready ? layoutNotice(ready) : null
  const formatError = onWorkspaceChange !== undefined ? workspace.format.error : null
  const editable = onWorkspaceChange !== undefined && formatError === null
  const notice =
    readNotice ??
    (placed?.failure
      ? `Couldn’t place the nodes from the layout file: ${placed.failure}. Showing the automatic layout.`
      : null)
  const pin = meta?.level
  const index = useMemo(
    () => buildReferenceIndex(workspace, new Map<string, 'macro' | 'task'>(pin ? [[path, pin]] : [])),
    [workspace, pin, path],
  )

  if (!definition || !graph) return <LoadFailure artifact={artifact} />
  if (!ready || !layout) {
    return (
      <div className="p-6">
        <Text color="gray">Loading layout…</Text>
      </div>
    )
  }
  const header =
    notice !== null || formatError !== null || artifact.warnings.length > 0 ? (
      <div className="flex flex-col gap-2 border-b border-(--gray-a4) px-4 py-2">
        {formatError !== null && (
          <Notice color="amber" icon="info">
            {`Editing is off: ${formatError.message}`}
          </Notice>
        )}
        {notice !== null && (
          <Notice color="amber" icon="info">
            {notice}
          </Notice>
        )}
        <ArtifactNotices artifact={artifact} />
      </div>
    ) : null
  if (editable) {
    return (
      <WorkflowEditor
        workspace={workspace}
        store={store}
        artifact={artifact}
        loaded={'loaded' in ready ? ready.loaded : { readFailed: ready.readFailed }}
        selection={raw}
        onSelectionChange={setRaw}
        onWorkspaceChange={onWorkspaceChange}
        onOpen={onOpen}
        autoFocus={autoFocus}
        shownBy={shownBy}
        header={header}
        focusRequest={focusRequest}
      />
    )
  }
  const selection = reconcileSelection(graph, raw)
  // TODO(#21): the same node-activation handler is in WorkflowEditor — one shared function for both.
  const activate = onOpen
    ? (chosen: Chosen) => {
        if (chosen.element !== 'node') return
        const drill = nodeDrill(workspace, index, artifact, chosen.index)
        if ((drill.kind === 'task' || drill.kind === 'workflow') && drill.open !== null) {
          onOpen(drill.open, { workflow: artifact.ref, nodeId: chosen.id })
        }
      }
    : undefined
  return (
    <div className="flex h-full min-h-0 flex-col">
      {header}
      {/* TODO(#21): this canvas + right-panel shell is also in WorkflowEditor — one shell with toolbar, canvas and panel slots. */}
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <CanvasErrorBoundary resetKey={graph}>
            <WorkflowCanvas
              graph={graph}
              layout={layout}
              selection={selection}
              onSelect={setRaw}
              onActivate={activate}
              autoFocus={autoFocus}
              focusRequest={focusRequest}
            />
          </CanvasErrorBoundary>
        </div>
        <Inspector
          workspace={workspace}
          artifact={artifact}
          definition={definition}
          graph={graph}
          index={index}
          selection={selection}
          onSelect={setRaw}
          onOpen={onOpen}
          shownBy={shownBy}
        />
      </div>
    </div>
  )
}

/** A workflow as a canvas with an inspector beside it: an editor when `onWorkspaceChange` is given, else read-only. */
export function WorkflowView(props: WorkflowViewProps) {
  if (props.artifact.loadError || props.artifact.model?.kind !== 'workflow') {
    return <LoadFailure artifact={props.artifact} />
  }
  return <LoadedWorkflow {...props} />
}
