import { Button, Code, Link, Text } from '@radix-ui/themes'
import type { DanglingEdge, GraphEdge, GraphNode, WorkflowGraph } from '@/canvas/graph/workflowGraph'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { FieldList, Mono, OtherFields } from '@/canvas/inspectorParts'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { EdgeEditFields } from '@/canvas/inspector/EdgeEditFields'
import { otherFields } from '@/canvas/fieldValues'

const MODELLED = ['id', 'source_id', 'target_id', 'condition']

const NO_TITLES: ReadonlyMap<number, string> = new Map()

/**
 * A node by its id, as a link that selects it; what the canvas calls it is in the tooltip. The panel's heading names
 * both ends already.
 */
function NodeLink({
  node,
  titles,
  onSelect,
}: {
  node: GraphNode | undefined
  titles: ReadonlyMap<number, string>
  onSelect: (s: CanvasSelection) => void
}) {
  if (!node) return null
  return (
    <Link asChild size="2">
      <button
        type="button"
        title={titles.get(node.index) ?? node.label}
        onClick={() => onSelect({ element: 'node', index: node.index, id: node.id })}
        className="cursor-pointer border-0 bg-transparent p-0 text-left"
      >
        <span className="font-mono text-[0.95em]">{node.id || '(no id)'}</span>
      </button>
    </Link>
  )
}

/** An edge: its ends (each selects its node), its condition in full, and where it comes in its source's out-edges. */
export function EdgeDetails({
  edge,
  graph,
  titles = NO_TITLES,
  onSelect,
  edit,
}: {
  edge: GraphEdge
  graph: WorkflowGraph
  /** What each node is called, by file index; a node with no entry shows its label. */
  titles?: ReadonlyMap<number, string>
  onSelect: (s: CanvasSelection) => void
  /** Turns the id and condition into fields and adds the order and delete buttons. */
  edit?: InspectorEditApi
}) {
  const source = graph.nodeAt(edge.source)
  const { position, of } = edge.outPosition
  return (
    <>
      {edit && <EdgeEditFields edge={edge} edit={edit} />}
      <FieldList
        rows={[
          { label: 'From', value: <NodeLink node={source} titles={titles} onSelect={onSelect} /> },
          { label: 'To', value: <NodeLink node={graph.nodeAt(edge.target)} titles={titles} onSelect={onSelect} /> },
          {
            // The field shows one line of a long condition; this shows all of it.
            label: 'Condition',
            hint: 'condition',
            value:
              edge.condition === null ? (
                <Text size="2" color="gray">
                  none
                </Text>
              ) : (
                <span className="whitespace-pre-wrap">
                  <Mono>{edge.condition}</Mono>
                </span>
              ),
          },
        ]}
      />
      <Text size="2" color="gray">
        Position {position} of {of} out-edges of <Code variant="ghost">{source?.id ?? ''}</Code>
        {edge.order !== null && ', evaluated in this order'}.
      </Text>
      {edge.mergeOrder !== null && (
        <Text size="2" color="gray">
          Merge order {edge.mergeOrder.position} of {edge.mergeOrder.of} (branches run in parallel and merge in edge-id
          order).
        </Text>
      )}
      <OtherFields fields={otherFields(edge.edge, MODELLED)} />
    </>
  )
}

/**
 * An edge with one end that names no node: the end it reaches, as a button that selects that node, and the end it doesn't,
 * as "not found". With `edit`, the edge can be deleted.
 */
export function DanglingEdgeDetails({
  edge,
  graph,
  titles = NO_TITLES,
  onSelect,
  edit,
}: {
  edge: DanglingEdge
  graph: WorkflowGraph
  titles?: ReadonlyMap<number, string>
  onSelect: (s: CanvasSelection) => void
  edit?: InspectorEditApi
}) {
  const anchor = <NodeLink node={graph.nodeAt(edge.anchor)} titles={titles} onSelect={onSelect} />
  const missing = (
    <Text color="red">
      not found: node <Code variant="ghost">{edge.missingId || '(no id)'}</Code>
    </Text>
  )
  const [from, to] = edge.anchorEnd === 'source' ? [anchor, missing] : [missing, anchor]
  return (
    <>
      <Text size="2" color="red">
        This edge names a node that doesn’t exist, so TNSW can’t start the workflow.
      </Text>
      <FieldList
        rows={[
          { label: 'From', value: from },
          { label: 'To', value: to },
        ]}
      />
      {edit && !edit.hidden.has(`e${edge.index}`) && (
        <div>
          <Button size="2" color="red" variant="soft" onClick={() => edit.remove('edge', edge.index)}>
            Delete edge
          </Button>
        </div>
      )}
      <OtherFields fields={otherFields(edge.edge, MODELLED)} />
    </>
  )
}
