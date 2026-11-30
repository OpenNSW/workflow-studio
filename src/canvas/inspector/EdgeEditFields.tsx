import { Button } from '@radix-ui/themes'
import { moveOutEdge, renameEdge, setEdgeCondition } from '@/domain/workflowEdit/ops'
import type { GraphEdge } from '@/canvas/graph/workflowGraph'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { CommitField } from '@/ui/CommitField'
import { problemTarget } from '@/problems/focusProblemField'

/**
 * An edge's editable fields: its id and condition, and, on a split gateway's out-edges, buttons that move it earlier or
 * later in the order core tries them.
 */
export function EdgeEditFields({ edge, edit }: { edge: GraphEdge; edit: InspectorEditApi }) {
  const { position, of } = edge.outPosition
  const condition = typeof edge.edge.condition === 'string' ? edge.edge.condition : ''
  const target = (member: string) =>
    edit.path === undefined ? undefined : problemTarget(edit.path, `/edges/${edge.index}${member}`)
  return (
    <div className="flex flex-col gap-3">
      <CommitField
        key={`edge:${edge.index}:id`}
        label="Edge id"
        caption="id"
        value={edge.id}
        inputProps={target('/id')}
        onCommit={(text) => edit.apply((s) => renameEdge(s, edge.index, text))}
      />
      <CommitField
        key={`edge:${edge.index}:condition`}
        label="Condition"
        caption="condition"
        value={condition}
        inputProps={target('/condition')}
        onCommit={(text) => edit.apply((s) => setEdgeCondition(s, edge.index, text))}
      />
      <div className="flex flex-wrap gap-2">
        {edge.order !== null && (
          <>
            <Button
              size="2"
              variant="soft"
              disabled={position <= 1}
              onClick={() => edit.apply((s) => moveOutEdge(s, edge.index, -1))}
            >
              Move edge earlier
            </Button>
            <Button
              size="2"
              variant="soft"
              disabled={position >= of}
              onClick={() => edit.apply((s) => moveOutEdge(s, edge.index, 1))}
            >
              Move edge later
            </Button>
          </>
        )}
        {!edit.hidden.has(`e${edge.index}`) && (
          <Button size="2" color="red" variant="soft" onClick={() => edit.remove('edge', edge.index)}>
            Delete edge
          </Button>
        )}
      </div>
    </div>
  )
}
