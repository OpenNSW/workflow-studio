import { useEffect, useMemo, useState } from 'react'
import { Callout, Code, Text } from '@radix-ui/themes'
import { ExclamationTriangleIcon, InfoCircledIcon } from '@radix-ui/react-icons'
import type { Artifact } from '@/domain/artifacts/types'
import { editorMetaPath, loadEditorMeta, type WorkflowEditorMeta } from '@/domain/editorMeta'
import { buildReferenceIndex } from '@/domain/references'
import type { WorkspaceStore } from '@/domain/storage'
import type { Workspace } from '@/domain/workspace'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { reconcileSelection, type CanvasSelection } from '@/canvas/graph/selection'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { CanvasErrorBoundary } from '@/canvas/CanvasErrorBoundary'
import { Inspector } from '@/canvas/Inspector'
import { WorkflowCanvas, type WorkflowCanvasProps } from '@/canvas/WorkflowCanvas'

export interface WorkflowViewProps {
  workspace: Workspace
  store: WorkspaceStore
  artifact: Artifact
  onActivate?: WorkflowCanvasProps['onActivate']
}

interface LoadedLayout {
  path: string
  meta: WorkflowEditorMeta | null
  /** Why the layout file wasn't used, when it wasn't. */
  notice: string | null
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

function LoadedWorkflow({ workspace, store, artifact, onActivate }: WorkflowViewProps) {
  const definition = artifact.model?.kind === 'workflow' ? artifact.model.value : null
  const [loaded, setLoaded] = useState<LoadedLayout | null>(null)
  const [raw, setRaw] = useState<CanvasSelection>(null)

  useEffect(() => {
    let cancelled = false
    const path = artifact.path
    const layoutPath = editorMetaPath(path) ?? path
    loadEditorMeta(store, artifact).then(
      (result) => {
        if (cancelled) return
        setLoaded({
          path,
          meta: result.error === null ? result.meta : null,
          notice: result.error === null ? null : `${result.error.message}. Showing the automatic layout.`,
        })
      },
      (error: unknown) => {
        if (cancelled) return
        const reason = error instanceof Error ? error.message : String(error)
        setLoaded({ path, meta: null, notice: `${layoutPath}: ${reason}. Showing the automatic layout.` })
      },
    )
    return () => {
      cancelled = true
    }
  }, [store, artifact])

  const ready = loaded?.path === artifact.path ? loaded : null
  const graph = useMemo(() => (definition ? buildWorkflowGraph(definition) : null), [definition])
  const nodes = ready?.meta?.nodes
  const layout = useMemo(() => (graph && ready ? layoutWorkflow(graph, nodes) : null), [graph, ready, nodes])
  const pin = ready?.meta?.level
  const index = useMemo(
    () => buildReferenceIndex(workspace, new Map<string, 'macro' | 'task'>(pin ? [[artifact.path, pin]] : [])),
    [workspace, pin, artifact.path],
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
  return (
    <div className="flex h-full min-h-0 flex-col">
      {(ready.notice !== null || artifact.warnings.length > 0) && (
        <div className="flex flex-col gap-2 border-b border-(--gray-a4) px-4 py-2">
          {ready.notice !== null && (
            <Notice color="amber" icon="info">
              {ready.notice}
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
          <CanvasErrorBoundary>
            <WorkflowCanvas
              graph={graph}
              layout={layout}
              selection={selection}
              onSelect={setRaw}
              onActivate={onActivate}
            />
          </CanvasErrorBoundary>
        </div>
        <Inspector
          artifact={artifact}
          definition={definition}
          graph={graph}
          index={index}
          selection={selection}
          onSelect={setRaw}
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
