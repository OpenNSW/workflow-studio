import { Handle, Position, useStore, type NodeProps } from '@xyflow/react'
import { LOW_DETAIL_ZOOM } from '@/canvas/graph/layout'
import type { WorkflowFlowNode } from '@/canvas/canvasModel'
import { NODE_KIND_STYLE, type NodeKindStyle } from '@/canvas/nodeStyle'

const HEXAGON = '0,50 7,0 93,0 100,50 93,100 7,100'

function palette(style: NodeKindStyle) {
  const c = style.color
  return {
    fill: style.solid ? `var(--${c}-${c === 'gray' ? 12 : 9})` : `var(--${c}-3)`,
    stroke: `var(--${c}-${style.solid ? 11 : 8})`,
    accent: `var(--${c}-9)`,
    text: style.solid ? 'white' : `var(--${c}-12)`,
    muted: style.solid ? 'rgb(255 255 255 / 0.8)' : `var(--${c}-11)`,
  }
}

/** One node: its shape and colour come from its kind, and its text is left out when the canvas is zoomed far out. */
export function WorkflowNodeView({ data, selected }: NodeProps<WorkflowFlowNode>) {
  const lowDetail = useStore((s) => s.transform[2] < LOW_DETAIL_ZOOM)
  const style = NODE_KIND_STYLE[data.kind]
  const colors = palette(style)
  const Icon = style.icon
  const ring = selected ? 'outline-2 outline-offset-2 outline-(--accent-9)' : ''
  const text = lowDetail ? null : (
    <>
      <span
        className="flex items-center gap-1 text-[10px] font-semibold tracking-wide uppercase"
        style={{ color: colors.muted }}
      >
        <Icon className="size-3 shrink-0" />
        {style.caption}
      </span>
      <span className="truncate text-[13px] leading-tight font-medium" style={{ color: colors.text }}>
        {data.label}
      </span>
      {data.detail !== null && (
        <span className="truncate font-mono text-[11px] leading-tight" style={{ color: colors.muted }}>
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
            <span className="truncate text-[13px] font-semibold">{data.label}</span>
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
        <div className="relative flex h-full min-w-0 flex-col justify-center gap-0.5 px-7">{text}</div>
      </div>
    )
  } else {
    const stack =
      style.shape === 'stack' ? `, 5px 5px 0 -1px var(--${style.color}-3), 5px 5px 0 0 var(--${style.color}-8)` : ''
    body = (
      <div
        className={`relative flex h-full w-full min-w-0 flex-col justify-center gap-0.5 overflow-hidden py-1.5 pr-3 pl-4 ${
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
        isConnectable={false}
        className="!size-0 !min-h-0 !min-w-0 !border-0 !opacity-0"
      />
      {body}
      <Handle
        type="source"
        position={Position.Right}
        isConnectable={false}
        className="!size-0 !min-h-0 !min-w-0 !border-0 !opacity-0"
      />
    </>
  )
}
