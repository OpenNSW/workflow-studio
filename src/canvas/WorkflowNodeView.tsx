import { Handle, Position, useStore, type NodeProps } from '@xyflow/react'
import { LOW_DETAIL_ZOOM } from '@/canvas/graph/layout'
import type { WorkflowFlowNode } from '@/canvas/canvasModel'
import { NODE_KIND_STYLE, nodePalette } from '@/canvas/nodeStyle'
import { ProblemMarker } from '@/canvas/ProblemMarker'

const HEXAGON = '0,50 7,0 93,0 100,50 93,100 7,100'

const HIDDEN_HANDLE = '!size-0 !min-h-0 !min-w-0 !border-0 !opacity-0'
const CONNECT_HANDLE =
  '!size-3 !min-h-0 !min-w-0 !rounded-full !border-2 !border-(--accent-9) !bg-(--color-panel-solid) hover:!bg-(--accent-9)'

/**
 * One node: its shape and colour come from its kind, and its text is left out when the canvas is zoomed far out. While
 * the canvas can connect nodes, its two handles are drawn.
 */
export function WorkflowNodeView({ id, data, selected }: NodeProps<WorkflowFlowNode>) {
  const lowDetail = useStore((s) => s.transform[2] < LOW_DETAIL_ZOOM)
  const connectable = useStore((s) => s.nodesConnectable)
  const style = NODE_KIND_STYLE[data.kind]
  const colors = nodePalette(style)
  const Icon = style.icon
  const ring = selected ? 'outline-2 outline-offset-2 outline-(--accent-9)' : ''
  const text = lowDetail ? null : (
    <>
      <span
        className="flex items-center gap-1 text-[10px] leading-3 font-semibold tracking-wide uppercase"
        style={{ color: colors.muted }}
      >
        <Icon className="size-3 shrink-0" />
        {style.caption}
      </span>
      <span
        className="line-clamp-2 text-[13px] leading-[15px] font-medium break-words"
        style={{ color: colors.text }}
        title={data.label}
      >
        {data.label}
      </span>
      {data.detail !== null && (
        <span className="truncate font-mono text-[11px] leading-[13px]" style={{ color: colors.muted }}>
          {data.detail}
        </span>
      )}
    </>
  )

  let body
  if (style.shape === 'terminal') {
    body = (
      <div
        className={`flex h-full w-full items-center justify-center gap-1.5 rounded-full px-4 shadow-sm ${ring}`}
        style={{ background: colors.fill, border: `1px solid ${colors.stroke}`, color: colors.text }}
      >
        {!lowDetail && (
          <>
            <Icon className="size-3.5 shrink-0" />
            <span className="truncate text-[13px] font-semibold" title={data.label}>
              {data.label}
            </span>
          </>
        )}
      </div>
    )
  } else if (style.shape === 'hexagon') {
    body = (
      <div className={`relative h-full w-full ${ring}`}>
        <svg
          className="absolute inset-0 size-full drop-shadow-sm"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon
            points={HEXAGON}
            fill={colors.fill}
            stroke={colors.stroke}
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="relative flex h-full min-w-0 flex-col justify-center gap-px px-7">{text}</div>
      </div>
    )
  } else {
    const stack =
      style.shape === 'stack' ? `, 5px 5px 0 -1px var(--${style.color}-3), 5px 5px 0 0 var(--${style.color}-8)` : ''
    body = (
      <div
        className={`relative flex h-full w-full min-w-0 flex-col justify-center gap-px overflow-hidden py-1 pr-3 pl-4 ${
          style.shape === 'rounded' ? 'rounded-3xl' : 'rounded-lg'
        } ${ring}`}
        style={{
          background: 'var(--color-panel-solid)',
          border: `1px ${style.shape === 'dashed' ? 'dashed' : 'solid'} ${colors.stroke}`,
          boxShadow: `0 1px 2px rgb(0 0 0 / 0.08)${stack}`,
        }}
      >
        <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: colors.accent }} />
        {text}
      </div>
    )
  }

  return (
    <>
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={connectable}
        className={connectable ? CONNECT_HANDLE : HIDDEN_HANDLE}
      />
      {body}
      <ProblemMarker id={id} marker={data.marker} />
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={connectable}
        className={connectable ? CONNECT_HANDLE : HIDDEN_HANDLE}
      />
    </>
  )
}
