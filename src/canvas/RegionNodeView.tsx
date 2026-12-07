import { Handle, Position, type NodeProps } from '@xyflow/react'
import { CornersIcon, StackIcon } from '@radix-ui/react-icons'
import type { RegionFlowNode } from '@/canvas/canvasModel'
import { ProblemMarker } from '@/canvas/ProblemMarker'
import { REGION_TONE } from '@/canvas/regionStyle'

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`

/** Handles the edges to and from the box attach to; nothing can be dragged from them. */
const EDGE_END = '!size-0 !min-h-0 !min-w-0 !border-0 !opacity-0'

/**
 * A collapsed region or block: what it is, its name, how much more it holds and its counts. Edges end at it, but nothing
 * can be connected to it. Enter or a double-click opens it a level.
 */
export function RegionNodeView({ id, data, selected }: NodeProps<RegionFlowNode>) {
  const ring = selected ? 'studio-selected' : ''
  const counts = `${plural(data.tasks, 'task')} · ${plural(data.gateways, 'gateway')}`
  const title = data.decision === null ? data.name : `${data.name}\n${data.decision}`
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} className={EDGE_END} />
      <div
        data-tone="region"
        className={`flex h-full w-full min-w-0 flex-col justify-center gap-px overflow-hidden rounded-lg border border-dashed ${REGION_TONE.border} py-1 pr-3 pl-4 ${ring}`}
        style={{ background: REGION_TONE.fill, boxShadow: REGION_TONE.stack }}
        title={title}
      >
        <span
          className={`flex items-center gap-1 text-[10px] leading-none font-semibold tracking-wide ${REGION_TONE.text} uppercase`}
        >
          <StackIcon className="size-3 shrink-0" />
          {data.kind === 'block' ? 'Block' : 'Region'}
          {data.more !== null && data.more > 0 && (
            <span className="font-medium tracking-normal normal-case">{`· +${data.more} more`}</span>
          )}
        </span>
        <span className={`line-clamp-2 text-[15px] leading-[1.15] font-semibold break-words ${REGION_TONE.strong}`}>
          {data.name}
        </span>
        <span className={`flex items-center gap-1 text-[11px] leading-tight ${REGION_TONE.text}`}>
          <span className="truncate">{counts}</span>
          {/* A pointer target for opening the box; the box itself takes Enter, so this stays out of the tab order. */}
          <span
            data-expand=""
            aria-hidden="true"
            title="Expand"
            className={`ml-auto flex size-3.5 shrink-0 cursor-pointer items-center justify-center rounded-(--radius-1) ${REGION_TONE.hover}`}
          >
            <CornersIcon className="size-3" />
          </span>
        </span>
      </div>
      <ProblemMarker id={id} marker={data.marker} />
      <Handle type="source" position={Position.Right} isConnectable={false} className={EDGE_END} />
    </>
  )
}
