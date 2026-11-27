import type { Artifact, WorkflowDefinition } from '@/domain/artifacts/types'
import type { ReferenceIndex } from '@/domain/references'
import type { CanvasSelection } from '@/canvas/graph/selection'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { EdgeDetails } from '@/canvas/EdgeDetails'
import { NodeDetails } from '@/canvas/NodeDetails'
import { WorkflowDetails } from '@/canvas/WorkflowDetails'

export interface InspectorProps {
  artifact: Artifact
  definition: WorkflowDefinition
  graph: WorkflowGraph
  index: ReferenceIndex
  /** Already reconciled with `graph`. A selection that finds no drawn entry shows the workflow. */
  selection: CanvasSelection
  onSelect: (s: CanvasSelection) => void
}

/** The side panel: the selected node or edge, or the workflow when nothing is selected. */
export function Inspector({ artifact, definition, graph, index, selection, onSelect }: InspectorProps) {
  const node = selection?.element === 'node' ? graph.nodeAt(selection.index) : undefined
  const edge = selection?.element === 'edge' ? graph.edgeAt(selection.index) : undefined
  return (
    <aside
      aria-label="Inspector"
      className="flex w-96 shrink-0 flex-col gap-4 overflow-y-auto border-l border-(--gray-a5) bg-(--color-panel-solid) p-5"
    >
      {node ? (
        <NodeDetails artifact={artifact} node={node} index={index} />
      ) : edge ? (
        <EdgeDetails edge={edge} graph={graph} onSelect={onSelect} />
      ) : (
        <WorkflowDetails artifact={artifact} definition={definition} graph={graph} index={index} />
      )}
    </aside>
  )
}
