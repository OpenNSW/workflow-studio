import { BaseEdge, useStore, type EdgeProps } from '@xyflow/react'
import { conditionSummary, routePath } from '@/canvas/graph/format'
import { LOW_DETAIL_ZOOM } from '@/canvas/graph/layout'
import { DIMMED_OPACITY, EDGE_COLOR, markerDescriptionId, type WorkflowFlowEdge } from '@/canvas/canvasModel'

const CHAR_WIDTH = 6.4
const BADGE_RADIUS = 10

function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10]}`
}

/** One edge, drawn along the route the layout gave it, with its evaluation order and condition at the route's label point. */
export function WorkflowEdgeView({ id, data, selected, markerEnd }: EdgeProps<WorkflowFlowEdge>) {
  const lowDetail = useStore((s) => s.transform[2] < LOW_DETAIL_ZOOM)
  if (!data) return null
  const { route, order, orderOf, condition, title, path, marker, dangling } = data
  const shown = condition === null ? null : conditionSummary(condition)
  const pillWidth = shown === null ? 0 : Array.from(shown).length * CHAR_WIDTH + 14
  const badgeX = shown === null ? 0 : -pillWidth / 2 - BADGE_RADIUS - 4
  return (
    <g style={path === 'off' ? { opacity: DIMMED_OPACITY } : undefined}>
      <BaseEdge
        id={id}
        path={routePath(route.points)}
        markerEnd={markerEnd}
        interactionWidth={20}
        style={{
          stroke: selected ? 'var(--accent-9)' : dangling ? 'var(--red-9)' : EDGE_COLOR,
          strokeWidth: selected ? 2.5 : 1.5,
          strokeDasharray: route.kind === 'back' || dangling ? '6 4' : undefined,
        }}
      />
      {condition === null ? <title>{title}</title> : <title data-title="condition">{condition}</title>}
      {marker !== null && <desc id={markerDescriptionId(id)}>{marker.description}</desc>}
      {marker !== null && (
        <g
          transform={`translate(${route.label.x} ${route.label.y - 18})`}
          aria-hidden="true"
          data-marker={marker.severity}
        >
          <circle r={9} fill={marker.severity === 'error' ? 'var(--red-9)' : 'var(--amber-9)'} />
          <text textAnchor="middle" dominantBaseline="central" fontSize={11} fontWeight={600} fill="white">
            {marker.errors > 0 ? marker.errors : marker.warnings}
          </text>
        </g>
      )}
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
              {selected && (
                <rect x={-pillWidth / 2} y={-10} width={pillWidth} height={20} rx={10} fill="var(--accent-a3)" />
              )}
              <text textAnchor="middle" dominantBaseline="central" fontSize={11} fill="var(--gray-12)">
                {shown}
              </text>
            </>
          )}
          {order !== null && (
            <>
              <circle cx={badgeX} r={BADGE_RADIUS} fill="var(--accent-9)" />
              <title data-title="order">{`Checked ${ordinal(order)} of ${orderOf}`}</title>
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
    </g>
  )
}
