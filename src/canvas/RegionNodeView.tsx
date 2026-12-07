import { Handle, Position, type NodeProps } from '@xyflow/react'
import { StackIcon } from '@radix-ui/react-icons'
import type { RegionFlowNode } from '@/canvas/canvasModel'
import { ProblemMarker } from '@/canvas/ProblemMarker'

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** Handles the edges to and from the box attach to; nothing can be dragged from them. */
const EDGE_END = '!size-0 !min-h-0 !min-w-0 !border-0 !opacity-0'

/** A collapsed region: its name and what is inside it. Edges end at it, but nothing can be connected to it. */
export function RegionNodeView({ id, data, selected }: NodeProps<RegionFlowNode>) {
  const ring = selected ? 'outline-2 outline-offset-2 outline-(--accent-9)' : ''
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} className={EDGE_END} />
      <div
        className={`flex h-full w-full min-w-0 flex-col justify-center gap-px overflow-hidden rounded-lg border border-dashed border-(--amber-9) bg-(--amber-3) py-1 pr-3 pl-4 ${ring}`}
        style={{ boxShadow: '5px 5px 0 -1px var(--amber-3), 5px 5px 0 0 var(--amber-8)' }}
      >
        <span className="flex items-center gap-1 text-[10px] font-semibold tracking-wide text-(--amber-11) uppercase">
          <StackIcon className="size-3 shrink-0" />
          Region
        </span>
        <span
          className="line-clamp-2 text-[13px] leading-tight font-medium break-words text-(--amber-12)"
          title={data.name}
        >
          {data.name}
        </span>
        <span className="truncate text-[11px] leading-tight text-(--amber-11)">
          {`${plural(data.tasks, 'task')} · ${plural(data.gateways, 'gateway')}`}
        </span>
      </div>
      <ProblemMarker id={id} marker={data.marker} />
      <Handle type="source" position={Position.Right} isConnectable={false} className={EDGE_END} />
    </>
  )
}
