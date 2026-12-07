import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { Badge } from '@radix-ui/themes'
import type { PanelTabId } from '@/ui/panelTabs'

export type { PanelTabId } from '@/ui/panelTabs'

export interface PanelTab {
  id: PanelTabId
  label: string
  count?: number
  content: ReactNode
}

export const PANEL_MIN_WIDTH = 320
export const PANEL_DEFAULT_WIDTH = 400
/** The widest the panel gets, as a share of the container, so the canvas keeps the rest. */
export const PANEL_MAX_SHARE = 0.45

const STORAGE_KEY = 'workflow-studio.panelWidth'
const KEY_STEP = 16

/** `stored` (400 when null) limited to `PANEL_MIN_WIDTH` and `PANEL_MAX_SHARE` of `container`; the minimum wins. */
// The function is exported beside the component because both size the same panel.
// eslint-disable-next-line react-refresh/only-export-components
export function panelWidth(stored: number | null, container: number): number {
  const widest = Math.floor(container * PANEL_MAX_SHARE)
  return Math.max(PANEL_MIN_WIDTH, Math.min(stored ?? PANEL_DEFAULT_WIDTH, widest))
}

function readStoredWidth(): number | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    const width = raw === null ? Number.NaN : Number(raw)
    return Number.isFinite(width) ? width : null
  } catch {
    // Blocked storage means the default width.
    return null
  }
}

function storeWidth(width: number): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(width))
  } catch {
    // Blocked storage keeps the width for this page only.
  }
}

/** The width of the element the panel sits in. */
function containerWidth(panel: HTMLElement | null): number {
  const width = panel?.parentElement?.clientWidth ?? 0
  return width > 0 ? width : window.innerWidth
}

export interface SidePanelProps {
  tabs: PanelTab[]
  active: PanelTabId
  onActiveChange: (id: PanelTabId) => void
  /** Takes no input, as while a save runs. */
  inert?: boolean
}

/**
 * The one panel at the right of a canvas: a resizable column of tabs. It renders nothing without tabs. A lone tab shows
 * its content alone, except Task, whose content has no header of its own, so its tab names it. An `active` tab that
 * isn't there shows the first. Only the active tab's content is mounted.
 */
export function SidePanel({ tabs, active, onActiveChange, inert }: SidePanelProps) {
  const root = useRef<HTMLDivElement>(null)
  const [container, setContainer] = useState(() => window.innerWidth)
  const [stored, setStored] = useState(readStoredWidth)
  const dragging = useRef(false)
  const widthNow = useRef(PANEL_DEFAULT_WIDTH)
  const panelId = useId()
  const hasTabs = tabs.length > 0
  const width = panelWidth(stored, container)
  useEffect(() => {
    widthNow.current = width
  })

  useLayoutEffect(() => {
    const measure = () => setContainer(containerWidth(root.current))
    measure()
    const parent = root.current?.parentElement
    if (!parent) return
    const observer = new ResizeObserver(measure)
    observer.observe(parent)
    return () => observer.disconnect()
  }, [hasTabs])

  useEffect(() => {
    const move = (event: globalThis.PointerEvent) => {
      if (!dragging.current || root.current === null) return
      setStored(panelWidth(root.current.getBoundingClientRect().right - event.clientX, container))
    }
    // The drag ends wherever the pointer is released or cancelled, and the width it reached is kept.
    const stop = () => {
      if (!dragging.current) return
      dragging.current = false
      storeWidth(widthNow.current)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [container])

  if (tabs.length === 0) return null
  const shown = tabs.find((t) => t.id === active) ?? tabs[0]

  function resize(next: number): void {
    const clamped = panelWidth(next, container)
    setStored(clamped)
    storeWidth(clamped)
  }
  function onResizeKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    resize(width + (event.key === 'ArrowLeft' ? KEY_STEP : -KEY_STEP))
  }
  function onPointerDown(event: PointerEvent<HTMLElement>): void {
    event.preventDefault()
    dragging.current = true
  }
  function onTabKeyDown(event: KeyboardEvent<HTMLElement>): void {
    const at = tabs.findIndex((t) => t.id === shown.id)
    const moves: Record<string, number> = {
      ArrowRight: (at + 1) % tabs.length,
      ArrowLeft: (at - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }
    if (!Object.hasOwn(moves, event.key)) return
    event.preventDefault()
    const next = tabs[moves[event.key]]
    onActiveChange(next.id)
    document.getElementById(`${panelId}-tab-${next.id}`)?.focus()
  }
  const showList = tabs.length > 1 || shown.id === 'task'

  return (
    <div
      ref={root}
      inert={inert}
      style={{ width }}
      className="relative flex h-full shrink-0 border-l border-(--gray-a5) bg-(--color-panel-solid)"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        aria-valuenow={width}
        aria-valuemin={PANEL_MIN_WIDTH}
        aria-valuemax={Math.max(PANEL_MIN_WIDTH, Math.floor(container * PANEL_MAX_SHARE))}
        tabIndex={0}
        onKeyDown={onResizeKeyDown}
        onPointerDown={onPointerDown}
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize touch-none hover:bg-(--accent-a5) focus-visible:bg-(--accent-a7) focus-visible:outline-none"
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {showList && (
          <div
            role="tablist"
            aria-label="Panel"
            onKeyDown={onTabKeyDown}
            className="flex shrink-0 gap-1 border-b border-(--gray-a5) px-2"
          >
            {tabs.map((tab) => {
              const selected = tab.id === shown.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`${panelId}-tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`${panelId}-panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => onActiveChange(tab.id)}
                  className={`-mb-px flex cursor-pointer items-center gap-1.5 border-0 border-b-2 bg-transparent px-3 py-2 text-(length:--font-size-2) font-medium hover:text-(--gray-12) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--accent-8) ${
                    selected ? 'border-(--accent-9) text-(--gray-12)' : 'border-transparent text-(--gray-11)'
                  }`}
                >
                  {tab.label}
                  {tab.count !== undefined && tab.count > 0 && (
                    <Badge color="red" variant="soft" size="1" aria-hidden="true">
                      {tab.count}
                    </Badge>
                  )}
                </button>
              )
            })}
          </div>
        )}
        {showList ? (
          <div
            role="tabpanel"
            id={`${panelId}-panel-${shown.id}`}
            aria-labelledby={`${panelId}-tab-${shown.id}`}
            className="@container min-h-0 flex-1 overflow-y-auto"
          >
            {shown.content}
          </div>
        ) : (
          <div className="@container min-h-0 flex-1 overflow-y-auto">{shown.content}</div>
        )}
      </div>
    </div>
  )
}
