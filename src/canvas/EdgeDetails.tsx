import { Button, Code, Link, Text } from '@radix-ui/themes'
import type { DanglingEdge, GraphEdge, GraphNode, WorkflowGraph } from '@/canvas/graph/workflowGraph'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { FieldList, OtherFields } from '@/canvas/inspectorParts'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { EdgeEditFields } from '@/canvas/inspector/EdgeEditFields'
import { otherFields } from '@/canvas/fieldValues'

const MODELLED = ['id', 'source_id', 'target_id', 'condition']

function NodeLink({ node, onSelect }: { node: GraphNode | undefined; onSelect: (s: CanvasSelection) => void }) {
  if (!node) return null
  return (
    <Link asChild size="2">
      <button
        type="button"
        onClick={() => onSelect({ element: 'node', index: node.index, id: node.id })}
        className="cursor-pointer border-0 bg-transparent p-0 text-left font-mono"
      >
        {node.id || '(no id)'}
      </button>
    </Link>
  )
}

/** An edge: its ends (each selects its node), its condition in full, and where it comes in its source's out-edges. */
export function EdgeDetails({
  edge,
  graph,
  onSelect,
  edit,
}: {
  edge: GraphEdge
  graph: WorkflowGraph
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
          { label: 'From', value: <NodeLink node={source} onSelect={onSelect} /> },
          { label: 'To', value: <NodeLink node={graph.nodeAt(edge.target)} onSelect={onSelect} /> },
          {
            // The field shows one line of a long condition; this shows all of it.
            label: 'condition',
            value:
              edge.condition === null ? (
                <Text color="gray">none</Text>
              ) : (
                <Code variant="ghost" size="2" className="break-words whitespace-pre-wrap">
                  {edge.condition}
                </Code>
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
  onSelect,
  edit,
}: {
  edge: DanglingEdge
  graph: WorkflowGraph
  onSelect: (s: CanvasSelection) => void
  edit?: InspectorEditApi
}) {
  const anchor = <NodeLink node={graph.nodeAt(edge.anchor)} onSelect={onSelect} />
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
