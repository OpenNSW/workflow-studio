import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { GhostFlowNode } from '@/canvas/canvasModel'

const EDGE_END = '!size-0 !min-h-0 !min-w-0 !border-0 !opacity-0'

/**
 * The stand-in for the node a dangling edge names and the workflow doesn't have: a dashed box in the error colour. Nothing
 * can be dragged to or from it.
 */
export function GhostNodeView({ data }: NodeProps<GhostFlowNode>) {
  return (
    <>
      {data.facing === 'left' ? (
        <Handle type="target" position={Position.Left} isConnectable={false} className={EDGE_END} />
      ) : (
        <Handle type="source" position={Position.Right} isConnectable={false} className={EDGE_END} />
      )}
      <div
        className="flex h-full w-full min-w-0 items-center justify-center rounded-lg border border-dashed border-(--red-9) bg-(--red-a2) px-3"
        title={`No node ${data.missingId}`}
      >
        <span className="truncate text-[12px] text-(--red-11)">
          Missing node <span className="font-mono">{data.missingId || '(no id)'}</span>
        </span>
      </div>
    </>
  )
}
