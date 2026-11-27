import { BaseEdge, useStore, type EdgeProps } from '@xyflow/react'
import { shortenCondition, routePath } from '@/canvas/graph/format'
import { LOW_DETAIL_ZOOM } from '@/canvas/graph/layout'
import { EDGE_COLOR, type WorkflowFlowEdge } from '@/canvas/canvasModel'

const CHAR_WIDTH = 6.4
const BADGE_RADIUS = 10

/** One edge, drawn along the route the layout gave it, with its evaluation order and condition at the route's label point. */
export function WorkflowEdgeView({ id, data, selected, markerEnd }: EdgeProps<WorkflowFlowEdge>) {
  const lowDetail = useStore((s) => s.transform[2] < LOW_DETAIL_ZOOM)
  if (!data) return null
  const { route, order, condition, title } = data
  const shown = condition === null ? null : shortenCondition(condition)
  const pillWidth = shown === null ? 0 : Array.from(shown).length * CHAR_WIDTH + 14
  const badgeX = shown === null ? 0 : -pillWidth / 2 - BADGE_RADIUS - 4
  return (
    <>
      <BaseEdge
        id={id}
        path={routePath(route.points)}
        markerEnd={markerEnd}
        interactionWidth={20}
        style={{
          stroke: selected ? 'var(--accent-9)' : EDGE_COLOR,
          strokeWidth: selected ? 2.5 : 1.5,
          strokeDasharray: route.kind === 'back' ? '6 4' : undefined,
        }}
      />
      <title>{title}</title>
      {!lowDetail && (shown !== null || order !== null) && (
        <g transform={`translate(${route.label.x} ${route.label.y})`} pointerEvents="all">
          {shown !== null && (
            <>
              <rect
                x={-pillWidth / 2}
                y={-10}
                width={pillWidth}
                height={20}
                rx={10}
                fill="var(--color-panel-solid)"
                stroke={selected ? 'var(--accent-9)' : 'var(--gray-7)'}
              />
              <text textAnchor="middle" dominantBaseline="central" fontSize={11} fill="var(--gray-12)">
                {shown}
              </text>
            </>
          )}
          {order !== null && (
            <>
              <circle cx={badgeX} r={BADGE_RADIUS} fill="var(--accent-9)" />
              <text
                x={badgeX}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={11}
                fontWeight={600}
                fill="white"
              >
                {order}
              </text>
            </>
          )}
        </g>
      )}
    </>
  )
}
