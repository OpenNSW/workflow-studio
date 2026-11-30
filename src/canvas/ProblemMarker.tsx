import type { CanvasMarker } from '@/canvas/graph/markers'
import { markerDescriptionId } from '@/canvas/canvasModel'

/**
 * The marker of a node or region box: a count badge in the top-right corner (red for errors, amber for warnings) and the
 * hidden description the element's `aria-describedby` names. Without a marker it renders nothing.
 */
export function ProblemMarker({ id, marker }: { id: string; marker: CanvasMarker | null }) {
  if (marker === null) return null
  const count = marker.errors > 0 ? marker.errors : marker.warnings
  const color = marker.severity === 'error' ? 'var(--red-9)' : 'var(--amber-9)'
  return (
    <>
      <span
        aria-hidden="true"
        data-marker={marker.severity}
        className="absolute -top-2 -right-2 z-[1] flex min-w-5 items-center justify-center rounded-full px-1 text-[11px] leading-5 font-semibold"
        style={{ background: color, color: marker.severity === 'error' ? 'white' : 'var(--amber-contrast)' }}
      >
        {count}
      </span>
      <span id={markerDescriptionId(id)} className="sr-only">
        {marker.description}
      </span>
    </>
  )
}
