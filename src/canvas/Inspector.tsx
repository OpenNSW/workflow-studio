import type { Artifact, ArtifactRef, WorkflowDefinition } from '@/domain/artifacts/types'
import type { OpenTarget } from '@/domain/drilldown'
import type { ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import type { CanvasSelection } from '@/canvas/graph/selection'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { EdgeDetails } from '@/canvas/EdgeDetails'
import { NodeDetails } from '@/canvas/NodeDetails'
import { WorkflowDetails } from '@/canvas/WorkflowDetails'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import type { ViewOrigin } from '@/workspace/viewStack'

export type { InspectorEditApi }

export interface InspectorProps {
  workspace: Workspace
  artifact: Artifact
  definition: WorkflowDefinition
  graph: WorkflowGraph
  index: ReferenceIndex
  /** Already reconciled with `graph`. A selection that finds no drawn entry shows the workflow. */
  selection: CanvasSelection
  onSelect: (s: CanvasSelection) => void
  /** Without it the inspector offers no open actions. The origin is the selected node, or null for the workflow. */
  onOpen?: (t: OpenTarget, from: ViewOrigin | null) => void
  /** The task template whose view shows the workflow; "Used by" leaves it out. */
  shownBy?: ArtifactRef
  /** Turns the selected entry's fields into inputs. Read-only without it. */
  edit?: InspectorEditApi
  /** Replaces the default width classes. */
  className?: string
}

/** The side panel: the selected node or edge, or the workflow when nothing is selected. */
export function Inspector({
  workspace,
  artifact,
  definition,
  graph,
  index,
  selection,
  onSelect,
  onOpen,
  shownBy,
  edit,
  className = 'w-96 shrink-0 border-l',
}: InspectorProps) {
  const node = selection?.element === 'node' ? graph.nodeAt(selection.index) : undefined
  const edge = selection?.element === 'edge' ? graph.edgeAt(selection.index) : undefined
  return (
    <aside
      aria-label="Inspector"
      className={`flex flex-col gap-4 overflow-y-auto border-(--gray-a5) bg-(--color-panel-solid) p-5 ${className}`}
    >
      {node ? (
        <NodeDetails
          workspace={workspace}
          artifact={artifact}
          node={node}
          index={index}
          onOpen={onOpen && ((target) => onOpen(target, { workflow: artifact.ref, nodeId: node.id }))}
          edit={edit}
        />
      ) : edge ? (
        <EdgeDetails edge={edge} graph={graph} onSelect={onSelect} edit={edit} />
      ) : (
        <WorkflowDetails
          workspace={workspace}
          artifact={artifact}
          definition={definition}
          graph={graph}
          index={index}
          onOpen={onOpen && ((target) => onOpen(target, null))}
          shownBy={shownBy}
          edit={edit}
        />
      )}
    </aside>
  )
}
