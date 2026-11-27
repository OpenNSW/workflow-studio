import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { Callout, Code, Text } from '@radix-ui/themes'
import { ExclamationTriangleIcon, InfoCircledIcon } from '@radix-ui/react-icons'
import type { Artifact } from '@/domain/artifacts/types'
import { nodeDrill, type OpenTarget } from '@/domain/drilldown'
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

function Notice({ color, icon, children }: { color: 'amber' | 'red'; icon: 'info' | 'warning'; children: string }) {
  return (
    <Callout.Root color={color} size="1">
      <Callout.Icon>{icon === 'info' ? <InfoCircledIcon /> : <ExclamationTriangleIcon />}</Callout.Icon>
      <Callout.Text>{children}</Callout.Text>
    </Callout.Root>
  )
}

function LoadFailure({ artifact }: { artifact: Artifact }) {
  const error = artifact.loadError
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 py-8">
      <Callout.Root color="red" role="alert">
        <Callout.Icon>
          <ExclamationTriangleIcon />
        </Callout.Icon>
        <Callout.Text>{error?.message ?? 'This artifact is not a workflow.'}</Callout.Text>
      </Callout.Root>
      <Text size="2" color="gray">
        <Code variant="ghost">{artifact.path}</Code>
        {error?.line !== undefined &&
          ` · line ${error.line}${error.column === undefined ? '' : `, column ${error.column}`}`}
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
    try {
      return { layout: layoutWorkflow(graph, nodes), failure: null }
    } catch (error) {
      // A stored layout the router can't handle must not take the screen down.
      return { layout: layoutWorkflow(graph), failure: error instanceof Error ? error.message : String(error) }
    }
  }, [graph, ready, nodes])
  const layout = placed?.layout ?? null
  const readNotice = ready ? layoutNotice(ready) : null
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
  const selection = reconcileSelection(graph, raw)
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
      {(notice !== null || artifact.warnings.length > 0) && (
        <div className="flex flex-col gap-2 border-b border-(--gray-a4) px-4 py-2">
          {notice !== null && (
            <Notice color="amber" icon="info">
              {notice}
            </Notice>
          )}
          {artifact.warnings.map((w) => (
            <Notice key={`${w.code}${w.pointer ?? ''}`} color="amber" icon="warning">
              {w.message}
            </Notice>
          ))}
        </div>
      )}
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
        />
      </div>
    </div>
  )
}

/** A workflow as a canvas with an inspector beside it. Nothing here writes to the workspace. */
export function WorkflowView(props: WorkflowViewProps) {
  if (props.artifact.loadError || props.artifact.model?.kind !== 'workflow') {
    return <LoadFailure artifact={props.artifact} />
  }
  return <LoadedWorkflow {...props} />
}
