import type { Artifact, ArtifactRef, WorkflowDefinition } from '@/domain/artifacts/types'
import { nodeDrill, stepJump, type OpenTarget } from '@/domain/drilldown'
import type { ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import type { CanvasSelection } from '@/canvas/graph/selection'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { DanglingEdgeDetails, EdgeDetails } from '@/canvas/EdgeDetails'
import { NodeDetails, type NodeRegion } from '@/canvas/NodeDetails'
import { WorkflowDetails } from '@/canvas/WorkflowDetails'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { PanelHeader } from '@/ui/PanelHeader'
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
  /** What each node is called, by file index; a node with no entry shows its label. */
  titles?: ReadonlyMap<number, string>
  /** The region the node at this index starts, if it starts one. */
  regionAt?: (nodeIndex: number) => NodeRegion | null
}

const NO_TITLES: ReadonlyMap<number, string> = new Map()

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
  titles = NO_TITLES,
  regionAt,
}: InspectorProps) {
  const node = selection?.element === 'node' ? graph.nodeAt(selection.index) : undefined
  const edge = selection?.element === 'edge' ? graph.edgeAt(selection.index) : undefined
  const dangling = selection?.element === 'edge' ? graph.danglingAt(selection.index) : undefined
  const openFromNode =
    node && onOpen ? (target: OpenTarget) => onOpen(target, { workflow: artifact.ref, nodeId: node.id }) : undefined
  const drill = node && onOpen ? nodeDrill(workspace, index, artifact, node.index) : null
  const jump = drill?.kind === 'step' && drill.step !== null ? stepJump(workspace, index, drill.step) : null
  const primary =
    drill?.kind === 'task' && openFromNode
      ? {
          label: 'Open task ›',
          accessibleName: `Open task ${drill.reference.targetId}`,
          onClick: () => openFromNode(drill.open),
        }
      : jump !== null && openFromNode
        ? {
            label: jump.crossBundle ? 'Open agency workflow ›' : 'Open workflow ›',
            accessibleName: `${jump.crossBundle ? 'Open agency workflow' : 'Open workflow'} ${jump.targetId}`,
            onClick: () => openFromNode(jump.open),
          }
        : undefined
  const opensSomething = primary !== undefined || (drill?.kind === 'workflow' && drill.open !== null)
  const nodeName = (i: number) => titles.get(i) ?? graph.nodeAt(i)?.label ?? ''
  const edgeTitle = (source: number, target: number) => `${nodeName(source)} → ${nodeName(target)}`
  const workflowName = typeof definition.name === 'string' && definition.name !== '' ? definition.name : null
  return (
    <aside aria-label="Inspector" className="flex flex-col gap-4 p-5 pt-0">
      {node ? (
        <PanelHeader
          kind="Node"
          title={titles.get(node.index) ?? node.label}
          id={node.id || undefined}
          primary={primary}
          hint={opensSomething ? 'Double-click or press Enter to open' : undefined}
          onClose={() => onSelect(null)}
        />
      ) : edge ? (
        <PanelHeader
          kind="Edge"
          title={edgeTitle(edge.source, edge.target)}
          id={edge.id || undefined}
          onClose={() => onSelect(null)}
        />
      ) : dangling ? (
        <PanelHeader kind="Edge" title={dangling.id || '(no id)'} onClose={() => onSelect(null)} />
      ) : (
        <PanelHeader
          kind="Workflow"
          title={workflowName ?? artifact.ref.id}
          id={workflowName === null ? undefined : artifact.ref.id}
        />
      )}
      {node ? (
        <NodeDetails
          workspace={workspace}
          artifact={artifact}
          node={node}
          index={index}
          graph={graph}
          titles={titles}
          region={regionAt?.(node.index) ?? null}
          onSelect={onSelect}
          onOpen={openFromNode}
          edit={edit}
        />
      ) : edge ? (
        <EdgeDetails edge={edge} graph={graph} titles={titles} onSelect={onSelect} edit={edit} />
      ) : dangling ? (
        <DanglingEdgeDetails edge={dangling} graph={graph} titles={titles} onSelect={onSelect} edit={edit} />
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
