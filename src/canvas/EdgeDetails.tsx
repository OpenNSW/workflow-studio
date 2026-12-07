import { Button, Code, Heading, Text } from '@radix-ui/themes'
import type { GraphEdge, GraphNode, WorkflowGraph } from '@/canvas/graph/workflowGraph'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { FieldList, OtherFields } from '@/canvas/inspectorParts'
import { otherFields } from '@/canvas/fieldValues'

const MODELLED = ['id', 'source_id', 'target_id', 'condition']

function NodeLink({ node, onSelect }: { node: GraphNode | undefined; onSelect: (s: CanvasSelection) => void }) {
  if (!node) return null
  return (
    <Button
      variant="ghost"
      size="2"
      onClick={() => onSelect({ element: 'node', index: node.index, id: node.id })}
      className="!m-0 font-mono"
    >
      {node.id || '(no id)'}
    </Button>
  )
}

/** An edge: its ends (each selects its node), its condition in full, and where it comes in its source's out-edges. */
export function EdgeDetails({
  edge,
  graph,
  onSelect,
}: {
  edge: GraphEdge
  graph: WorkflowGraph
  onSelect: (s: CanvasSelection) => void
}) {
  const source = graph.nodeAt(edge.source)
  const { position, of } = edge.outPosition
  return (
    <>
      <div className="flex flex-col gap-1">
        <Text size="1" color="gray" weight="medium">
          Edge
        </Text>
        <Heading as="h2" size="4">
          {edge.id || '(no id)'}
        </Heading>
      </div>
      <FieldList
        rows={[
          { label: 'id', value: <Code variant="ghost">{edge.id || '(no id)'}</Code> },
          { label: 'From', value: <NodeLink node={source} onSelect={onSelect} /> },
          { label: 'To', value: <NodeLink node={graph.nodeAt(edge.target)} onSelect={onSelect} /> },
          {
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
