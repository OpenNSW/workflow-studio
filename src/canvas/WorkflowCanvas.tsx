import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import {
  Background,
  BackgroundVariant,
  ControlButton,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  type Connection,
  type OnError,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  DimensionsIcon,
  EnterFullScreenIcon,
  EyeNoneIcon,
  EyeOpenIcon,
  MagnifyingGlassIcon,
  MinusIcon,
  PlusIcon,
  TargetIcon,
} from '@radix-ui/react-icons'
import { Button, useThemeContext } from '@radix-ui/themes'
import {
  CANVAS_MIN_ZOOM,
  READABLE_ZOOM,
  ZOOM_STEP,
  fitViewport,
  openingViewport,
  overviewViewport,
  readableFitViewport,
  type Size,
  type WorkflowLayout,
} from '@/canvas/graph/layout'
import { neighbourhood, pathThrough } from '@/canvas/graph/paths'
import type { FoundNode } from '@/canvas/graph/findNode'
import {
  canvasKeyAction,
  displayKey,
  focusOrder,
  moveFocus,
  spatialMove,
  reconcileShown,
  selectionKey,
  selectionOfKey,
  type CanvasSelection,
  type Chosen,
  type ElementKey,
} from '@/canvas/graph/selection'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { editKeyAction, isTextEntry, type EditKeyAction } from '@/canvas/graph/editKeys'
import type { Centre } from '@/domain/workflowEdit/state'
import {
  FOCUS_DIMMED_OPACITY,
  canvasColorMode,
  toFlowEdges,
  toFlowNodes,
  type RegionLabel,
  type GhostFlowNode,
  type RegionFlowNode,
  type WorkflowFlowNode,
} from '@/canvas/canvasModel'
import type { CanvasMarker } from '@/canvas/graph/markers'
import { FindNode } from '@/canvas/FindNode'
import { GhostNodeView } from '@/canvas/GhostNodeView'
import { RegionNodeView } from '@/canvas/RegionNodeView'
import { usePageDark } from '@/canvas/usePageDark'
import { NODE_KIND_STYLE } from '@/canvas/nodeStyle'
import { REGION_TONE } from '@/canvas/regionStyle'
import { WorkflowEdgeView } from '@/canvas/WorkflowEdgeView'
import { WorkflowNodeView } from '@/canvas/WorkflowNodeView'

/** The drag data a palette entry carries: the entry's key. */
export const PALETTE_MIME = 'application/x-workflow-studio-palette'

/** What the canvas calls when the user edits on it. Without these the canvas is read-only. */
export interface CanvasEditHandlers {
  /** While a node is dragged: its centre under the pointer. */
  onDrag(index: number, centre: Centre): void
  onDragEnd(index: number, centre: Centre): void
  /** A drag from the source node's handle to the target node. */
  onConnect(sourceIndex: number, targetIndex: number): void
  /** `target` is the element that has DOM focus. */
  onEditKey(action: EditKeyAction, target: Chosen): void
  /** A palette entry dropped at `centre`. */
  onPaletteDrop(entryKey: string, centre: Centre): void
}

export interface WorkflowCanvasProps {
  graph: WorkflowGraph
  layout: WorkflowLayout
  selection: CanvasSelection
  onSelect: (s: CanvasSelection) => void
  /**
   * Called for Enter on the element that is already selected, and for a double-click on a node. Returns why nothing
   * opened, which the canvas says in its status line, or null when something did.
   */
  onActivate?: (s: Chosen) => string | null
  /** Moves focus to the focusable node, or to the canvas, when it first shows. */
  autoFocus?: boolean
  /** Turns on dragging, connecting, the editing keys and palette drops. */
  edit?: CanvasEditHandlers
  /**
   * Moves the roving focus to this element and pans it into view. DOM focus follows only when it is inside the canvas or
   * lost, so a request made from the palette leaves focus there.
   */
  focusRequest?: Chosen | null
  /** What each node is called, by file index; a node with no entry shows its label. */
  titles?: ReadonlyMap<number, string>
  /** The name and counts of every region, by the split's file index; a collapsed region's box says them. */
  regions?: ReadonlyMap<number, RegionLabel>
  /** Enter, a double-click or the expand control on a region's box. */
  onExpandRegion?: (split: number) => void
  onCollapseAll?: () => void
  /**
   * Whether "Collapse all regions" is offered; without it, it is offered while fewer boxes are drawn than `regions` has
   * entries.
   */
  canCollapseRegions?: boolean
  onExpandAll?: () => void
  /** Goes back to the overview the canvas picked; given only when the view isn't it. */
  onOverview?: () => void
  /** The canvas's size, each time it is known or changes. */
  onViewportSize?: (size: Size) => void
  /** Keeps the opening viewport back, as while the view the canvas opens with is still being picked for its size. */
  holdOpening?: boolean
  /** True while the view is the overview the canvas picked to fit, which opens whole at `OVERVIEW_ZOOM` or more. */
  overview?: boolean
  /** Find node picked a node hidden in a collapsed region: expand what holds it so it is drawn. */
  onReveal?: (nodeIndex: number) => void
  /** The problem marker of each node, edge and region box, by element key. */
  markers?: ReadonlyMap<ElementKey, CanvasMarker>
  /** Said, politely, when a move or an add is tried while regions are collapsed and `edit` is on. */
  geometryHint?: string
}

const NODE_TYPES = { workflow: WorkflowNodeView, region: RegionNodeView, ghost: GhostNodeView }
const EDGE_TYPES = { workflow: WorkflowEdgeView }
const ELEMENT = '.react-flow__node[data-id], .react-flow__edge[data-id]'

// React Flow's pan and node-drag handlers need a browser event view that jsdom's user events don't carry, so tests keep
// them from starting on a node or edge. In the browser nothing carries the classes and a drag pans or moves a node.
const NO_PAN = import.meta.env.MODE === 'test' ? 'nopan nodrag' : undefined

// React Flow reports a container with no height (code 004) in the browser; jsdom has no layout, so tests drop it.
const onError: OnError | undefined =
  import.meta.env.MODE === 'test'
    ? (code, message) => {
        if (code !== '004') console.warn(message)
      }
    : undefined

const PAN_MARGIN = 40
const NO_TITLES: ReadonlyMap<number, string> = new Map()

/** Where an element sits in flow coordinates: a node's centre, an edge's label point. */
function centreOfElement(layout: WorkflowLayout, chosen: Chosen): Centre | null {
  if (chosen.element === 'node') {
    const box = layout.byIndex.get(chosen.index)
    if (box) return { x: box.x, y: box.y }
    const region = layout.regionBoxes.find((b) => b.split === layout.regionOf.get(chosen.index))
    return region ? { x: region.x, y: region.y } : null
  }
  return layout.routes.get(chosen.index)?.label ?? null
}

function minimapColor(node: WorkflowFlowNode | RegionFlowNode | GhostFlowNode): string {
  if (node.type === 'region') return REGION_TONE.minimap
  if (node.type === 'ghost') return 'var(--red-8)'
  return `var(--${NODE_KIND_STYLE[node.data.kind].color}-7)`
}

/**
 * The element that holds the roving focus, as something drawn: a node a collapsed region hides is its region's box, and
 * an element that isn't drawn at all is none, so the canvas always keeps one element in the tab order.
 */
function drawnFocus(order: Chosen[], layout: WorkflowLayout, focus: CanvasSelection): CanvasSelection {
  if (focus === null) return null
  const at = focus.element === 'node' ? (layout.regionOf.get(focus.index) ?? focus.index) : focus.index
  return order.find((o) => o.element === focus.element && o.index === at) ?? null
}

/** The node an edge the layout doesn't draw hangs on, the one inside a collapsed region; null for an edge that is drawn. */
function hiddenEdgeEnd(graph: WorkflowGraph, layout: WorkflowLayout, edge: number): number | null {
  if (layout.routes.has(edge)) return null
  const anchor = graph.edgeAt(edge)?.source ?? graph.danglingAt(edge)?.anchor
  return anchor ?? null
}

const round2 = (n: number): number => Math.round(n * 100) / 100

/** The DOM id of the React Flow element holding `target`, or null. */
function dataIdOf(target: EventTarget): string | null {
  const found = target instanceof Element ? target.closest(ELEMENT) : null
  return found?.getAttribute('data-id') ?? null
}

function Canvas({
  graph,
  layout,
  selection,
  onSelect,
  onActivate,
  autoFocus,
  edit,
  focusRequest,
  titles,
  regions,
  onExpandRegion,
  onCollapseAll,
  canCollapseRegions,
  onExpandAll,
  onOverview,
  onViewportSize,
  holdOpening,
  overview,
  onReveal,
  markers,
  geometryHint,
}: WorkflowCanvasProps) {
  const { setViewport, setCenter, getViewport, screenToFlowPosition } = useReactFlow()
  const width = useStore((s) => s.width)
  const height = useStore((s) => s.height)
  const transform = useStore((s) => s.transform)
  const [findOpen, setFindOpen] = useState(false)
  const [blocked, setBlocked] = useState(false)
  // Why the last activation opened nothing; cleared by the next key, click or selection.
  const [activateNote, setActivateNote] = useState<string | null>(null)
  const [overviewHidden, setOverviewHidden] = useState(false)
  // Focus mode keeps only what lies a couple of steps up- and downstream of the selection bright.
  const [focusMode, setFocusMode] = useState(false)
  const centreOnPick = useRef<number | null>(null)
  const { appearance } = useThemeContext()
  const pageDark = usePageDark()
  const section = useRef<HTMLElement>(null)
  const opened = useRef(false)
  const [rawFocus, setRawFocus] = useState<CanvasSelection>(selection)
  const order = useMemo(() => focusOrder(graph, layout), [graph, layout])
  const current = reconcileShown(graph, selection)
  const focus = drawnFocus(order, layout, reconcileShown(graph, rawFocus)) ?? order[0] ?? null
  const path = useMemo(
    () => (focusMode ? neighbourhood(graph, current) : pathThrough(graph, current)),
    [graph, current, focusMode],
  )
  const dimmed = focusMode ? FOCUS_DIMMED_OPACITY : undefined
  const nodes = useMemo(
    () =>
      toFlowNodes(graph, layout, {
        selection: current,
        focus,
        className: NO_PAN,
        titles,
        regions,
        path,
        markers,
        dimmed,
      }),
    [graph, layout, current, focus, titles, regions, path, markers, dimmed],
  )
  const edges = useMemo(
    () => toFlowEdges(graph, layout, { selection: current, focus, className: NO_PAN, path, markers, dimmed }),
    [graph, layout, current, focus, path, markers, dimmed],
  )
  const editing = edit !== undefined
  const geometryLocked = editing && layout.collapsedView
  const regionCount = regions?.size ?? 0
  const anyCollapsed = layout.regionBoxes.length > 0
  // The whole workflow is in view when the layout's bounds sit inside the viewport.
  const { minX, minY, maxX, maxY } = layout.bounds
  const wholeInView =
    width > 0 &&
    height > 0 &&
    minX * transform[2] + transform[0] >= 0 &&
    minY * transform[2] + transform[1] >= 0 &&
    maxX * transform[2] + transform[0] <= width &&
    maxY * transform[2] + transform[1] <= height
  const minimapHeight = Math.round(Math.min(Math.max((180 * (maxY - minY)) / Math.max(maxX - minX, 1), 48), 140))
  const offerCollapseRegions = canCollapseRegions ?? (regionCount > 0 && layout.regionBoxes.length < regionCount)

  // Focuses once per mount: the canvas first, then, once React Flow has taken the nodes, the node that holds the roving
  // focus.
  const taken = useStore((s) => s.nodeLookup.size)
  const focusedNode = useRef(false)
  useEffect(() => {
    if (!autoFocus || focusedNode.current) return
    const root = section.current
    const node = root?.querySelector<HTMLElement>('[data-id][tabindex="0"]')
    ;(node ?? root)?.focus()
    // Later changes to the nodes never move focus again. A workflow with no nodes has none to wait for.
    focusedNode.current = (node !== null && node !== undefined) || order.length === 0
  }, [autoFocus, taken, order.length])

  // A focus request moves the roving focus, then DOM focus and the viewport once the element is drawn.
  const [seenRequest, setSeenRequest] = useState(focusRequest)
  if (focusRequest !== seenRequest) {
    setSeenRequest(focusRequest)
    if (focusRequest) setRawFocus(focusRequest)
  }
  const wanted = useRef<Chosen | null>(null)
  useEffect(() => {
    wanted.current = focusRequest ?? null
  }, [focusRequest])
  useEffect(() => {
    const want = wanted.current
    const root = section.current
    if (want === null || root === null) return
    // A node a collapsed region hides, or an edge it hides (revealed by its source), is expanded and centred as Find does.
    const hiddenAt = want.element === 'node' ? want.index : hiddenEdgeEnd(graph, layout, want.index)
    if (hiddenAt !== null && layout.regionOf.has(hiddenAt)) {
      wanted.current = null
      revealAndCentre(hiddenAt, true)
      return
    }
    const element = root.querySelector<HTMLElement>(`[data-id="${displayKey(want, layout)}"]`)
    if (element === null) return
    wanted.current = null
    const active = document.activeElement
    if (active === null || active === document.body || root.contains(active)) element.focus()
    const centre = centreOfElement(layout, want)
    if (centre === null || width <= 0 || height <= 0) return
    const view = getViewport()
    const x = centre.x * view.zoom + view.x
    const y = centre.y * view.zoom + view.y
    if (x < PAN_MARGIN || y < PAN_MARGIN || x > width - PAN_MARGIN || y > height - PAN_MARGIN) {
      void setCenter(centre.x, centre.y, { zoom: view.zoom, duration: 200 })
    }
  })

  useEffect(() => {
    if (width > 0 && height > 0) onViewportSize?.({ width, height })
  }, [width, height, onViewportSize])

  useEffect(() => {
    if (opened.current || holdOpening) return
    // The overview the canvas picked to fit opens whole; any other view opens whole when that is readable, else at the
    // readable zoom from START.
    const view =
      overview && layout.collapsedView
        ? overviewViewport(layout, { width, height })
        : openingViewport(graph, layout, { width, height })
    if (view === null) return
    opened.current = true
    // A view that opens with something selected, as after a reload, shows it.
    const at = current === null ? null : centreOfElement(layout, current)
    if (at === null) void setViewport(view)
    else void setCenter(at.x, at.y, { zoom: Math.max(view.zoom, READABLE_ZOOM) })
  }, [graph, layout, width, height, setViewport, setCenter, current, holdOpening, overview])

  // "Collapse to overview" shows the whole overview once it is laid out.
  const fitOverview = useRef(false)
  useEffect(() => {
    if (!fitOverview.current || !overview || !layout.collapsedView) return
    fitOverview.current = false
    const view = overviewViewport(layout, { width, height })
    if (view !== null) void setViewport(view, { duration: 200 })
  }, [overview, layout, width, height, setViewport])

  // A node Find picked is centred once it is drawn, which is after a region that hid it has expanded.
  useEffect(() => {
    const index = centreOnPick.current
    const box = index === null ? undefined : layout.byIndex.get(index)
    if (box === undefined) return
    centreOnPick.current = null
    void setCenter(box.x, box.y, { zoom: 1 })
  })

  // The hint is for the regions that are collapsed now.
  const [seenLocked, setSeenLocked] = useState(geometryLocked)
  if (seenLocked !== geometryLocked) {
    setSeenLocked(geometryLocked)
    setBlocked(false)
  }

  // `/` opens Find node from anywhere on the page except a text field or a dialog.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target
      if (
        isTextEntry(target) ||
        (target instanceof Element && target.closest('[role="dialog"], [role="alertdialog"]'))
      ) {
        return
      }
      event.preventDefault()
      setFindOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /** Pans `to` into view when it is near or past the canvas edge, at a readable zoom. */
  function panTo(to: Chosen) {
    const centre = centreOfElement(layout, to)
    if (centre === null || width <= 0 || height <= 0) return
    const view = getViewport()
    const x = centre.x * view.zoom + view.x
    const y = centre.y * view.zoom + view.y
    // The whole box has to be in view, not only its centre.
    const box = layout.byIndex.get(to.index) ?? layout.regionBoxes.find((b) => b.split === to.index)
    const reachX = to.element === 'node' && box !== undefined ? (box.width / 2) * view.zoom : 0
    const reachY = to.element === 'node' && box !== undefined ? (box.height / 2) * view.zoom : 0
    if (
      x - reachX < PAN_MARGIN ||
      y - reachY < PAN_MARGIN ||
      x + reachX > width - PAN_MARGIN ||
      y + reachY > height - PAN_MARGIN
    ) {
      void setCenter(centre.x, centre.y, { zoom: Math.max(view.zoom, READABLE_ZOOM), duration: 200 })
    }
  }

  function fitReadable() {
    const view = readableFitViewport(graph, layout, { width, height })
    if (view !== null) void setViewport(view, { duration: 200 })
  }

  function fitWhole() {
    const view = fitViewport(layout, { width, height })
    if (view !== null) void setViewport(view, { duration: 200 })
  }

  /** Zooms about the middle of the canvas by `factor`. */
  function zoomBy(factor: number) {
    const view = getViewport()
    const zoom = Math.min(Math.max(view.zoom * factor, CANVAS_MIN_ZOOM), 2)
    const ratio = zoom / view.zoom
    void setViewport(
      { x: width / 2 - (width / 2 - view.x) * ratio, y: height / 2 - (height / 2 - view.y) * ratio, zoom },
      { duration: 200 },
    )
  }

  /** Centres the node once it is drawn, after expanding the region that hides it. */
  function revealAndCentre(index: number, hiddenInRegion: boolean) {
    centreOnPick.current = index
    if (hiddenInRegion) onReveal?.(index)
  }

  function pick(found: FoundNode) {
    setFindOpen(false)
    revealAndCentre(found.index, found.inRegion !== null)
    onSelect({ element: 'node', index: found.index, id: found.id })
    section.current?.focus()
  }

  function elementOf(target: EventTarget): Chosen | null {
    const key = dataIdOf(target)
    return key === null ? null : selectionOfKey(graph, key)
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && !event.altKey) {
      event.preventDefault()
      setFindOpen(true)
      return
    }
    if (
      (event.key === 'f' || event.key === 'F') &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !isTextEntry(event.target)
    ) {
      event.preventDefault()
      // Turning focus on with nothing selected focuses on the element that has keyboard focus.
      const here = focusMode || current !== null ? null : elementOf(event.target)
      if (here !== null) onSelect(here)
      setFocusMode(!focusMode)
      return
    }
    const action = canvasKeyAction(event.nativeEvent)
    // A region's box can be selected, expanded and focused; no key edits it.
    const onBox = dataIdOf(event.target)?.startsWith('r') ?? false
    if (action === null) {
      const editAction = edit && !onBox ? editKeyAction(event.nativeEvent) : null
      const target = editAction ? elementOf(event.target) : null
      if (edit && editAction && target) {
        event.preventDefault()
        if (geometryLocked && editAction.kind === 'move') setBlocked(true)
        else edit.onEditKey(editAction, target)
      }
      return
    }
    const from = elementOf(event.target)
    setActivateNote(null)
    switch (action) {
      case 'right':
      case 'left':
      case 'up':
      case 'down':
      case 'edge-out':
      case 'edge-in':
      case 'first':
      case 'last': {
        if (from === null) return
        event.preventDefault()
        const to =
          action === 'first' || action === 'last'
            ? moveFocus(order, from, action)
            : spatialMove(graph, layout, order, from, action)
        if (to === null) return
        section.current?.querySelector<HTMLElement>(`[data-id="${displayKey(to, layout)}"]`)?.focus()
        panTo(to)
        setRawFocus(to)
        return
      }
      case 'select':
      case 'activate': {
        if (from === null) return
        event.preventDefault()
        if (onBox && action === 'activate' && from.element === 'node') {
          onExpandRegion?.(from.index)
          return
        }
        const selected = current !== null && selectionKey(current) === selectionKey(from)
        if (action === 'activate' && selected) setActivateNote(onActivate?.(from) ?? null)
        else onSelect(from)
        return
      }
      case 'clear':
        setFocusMode(false)
        onSelect(null)
        return
      case 'zoom-in':
        zoomBy(ZOOM_STEP)
        return
      case 'zoom-out':
        zoomBy(1 / ZOOM_STEP)
        return
      case 'fit':
        fitReadable()
        return
    }
  }

  function centreOfDragged(node: { id: string; position: { x: number; y: number } }) {
    const chosen = selectionOfKey(graph, node.id)
    const box = chosen?.element === 'node' ? layout.byIndex.get(chosen.index) : undefined
    if (chosen === null || chosen.element !== 'node' || box === undefined) return null
    return { index: chosen.index, centre: { x: node.position.x + box.width / 2, y: node.position.y + box.height / 2 } }
  }

  function onConnect(connection: Connection) {
    const source = selectionOfKey(graph, connection.source)
    const target = selectionOfKey(graph, connection.target)
    if (edit && source?.element === 'node' && target?.element === 'node') edit.onConnect(source.index, target.index)
  }

  function carriesPalette(event: DragEvent<HTMLElement>): boolean {
    return edit !== undefined && Array.from(event.dataTransfer.types).includes(PALETTE_MIME)
  }

  return (
    <section
      ref={section}
      aria-label="Workflow canvas"
      data-viewport={`${round2(transform[0])} ${round2(transform[1])} ${round2(transform[2])}`}
      tabIndex={-1}
      className="h-full w-full"
      onKeyDown={onKeyDown}
      onDragOver={(event) => {
        if (!carriesPalette(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDrop={(event) => {
        if (!edit || !carriesPalette(event)) return
        event.preventDefault()
        if (geometryLocked) {
          setBlocked(true)
          return
        }
        const key = event.dataTransfer.getData(PALETTE_MIME)
        if (key !== '') edit.onPaletteDrop(key, screenToFlowPosition({ x: event.clientX, y: event.clientY }))
      }}
      onFocus={(event) => {
        const focused = elementOf(event.target)
        if (focused !== null) setRawFocus(focused)
      }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        minZoom={CANVAS_MIN_ZOOM}
        nodesDraggable={editing && !layout.collapsedView}
        nodesConnectable={editing}
        disableKeyboardA11y={editing}
        elementsSelectable={false}
        deleteKeyCode={null}
        zoomOnDoubleClick={false}
        onlyRenderVisibleElements={false}
        colorMode={canvasColorMode(appearance, pageDark)}
        attributionPosition="bottom-center"
        onError={onError}
        onNodeClick={(event, node) => {
          setActivateNote(null)
          const chosen = selectionOfKey(graph, node.id)
          const onExpand = event.target instanceof Element && event.target.closest('[data-expand]') !== null
          if (node.type === 'region' && onExpand && chosen?.element === 'node') {
            onExpandRegion?.(chosen.index)
            return
          }
          onSelect(chosen)
        }}
        onEdgeClick={(_, edge) => {
          setActivateNote(null)
          onSelect(selectionOfKey(graph, edge.id))
        }}
        onNodeDoubleClick={(_, node) => {
          const chosen = selectionOfKey(graph, node.id)
          if (node.type === 'region' && chosen?.element === 'node') {
            onExpandRegion?.(chosen.index)
            return
          }
          onSelect(chosen)
          if (chosen !== null) setActivateNote(onActivate?.(chosen) ?? null)
        }}
        onPaneClick={() => {
          setActivateNote(null)
          onSelect(null)
        }}
        onNodeDrag={(_, node) => {
          const dragged = centreOfDragged(node)
          if (edit && dragged) edit.onDrag(dragged.index, dragged.centre)
        }}
        onNodeDragStop={(_, node) => {
          const dragged = centreOfDragged(node)
          if (edit && dragged) edit.onDragEnd(dragged.index, dragged.centre)
        }}
        onConnect={onConnect}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} color="var(--gray-6)" />
        {!wholeInView && !overviewHidden && (
          <MiniMap
            pannable
            zoomable
            ariaLabel="Workflow overview"
            nodeColor={minimapColor}
            nodeStrokeWidth={0}
            maskColor={pageDark ? 'var(--black-a6)' : 'var(--gray-a3)'}
            bgColor="var(--color-panel-solid)"
            style={{
              width: 180,
              height: minimapHeight,
              borderRadius: 'var(--radius-3)',
              border: '1px solid var(--gray-a5)',
            }}
          />
        )}
        <Controls showInteractive={false} showFitView={false} showZoom={false} position="bottom-left">
          <ControlButton onClick={() => zoomBy(ZOOM_STEP)} title="Zoom in" aria-label="zoom in">
            <PlusIcon />
          </ControlButton>
          <ControlButton onClick={() => zoomBy(1 / ZOOM_STEP)} title="Zoom out" aria-label="zoom out">
            <MinusIcon />
          </ControlButton>
          <ControlButton onClick={fitReadable} title="Fit view" aria-label="fit view">
            <EnterFullScreenIcon />
          </ControlButton>
          <ControlButton onClick={fitWhole} title="Show whole workflow" aria-label="Show whole workflow">
            <DimensionsIcon />
          </ControlButton>
          {!wholeInView && (
            <ControlButton
              onClick={() => setOverviewHidden((h) => !h)}
              title={overviewHidden ? 'Show overview' : 'Hide overview'}
              aria-label={overviewHidden ? 'Show overview' : 'Hide overview'}
              aria-pressed={!overviewHidden}
            >
              {overviewHidden ? <EyeOpenIcon /> : <EyeNoneIcon />}
            </ControlButton>
          )}
        </Controls>
        <Panel position="top-left" className="flex flex-col items-start gap-2">
          <div role="toolbar" aria-label="Canvas tools" className="flex flex-wrap items-center gap-1.5">
            <Button size="1" variant="surface" color="gray" onClick={() => setFindOpen(true)} title="Find a node (/)">
              <MagnifyingGlassIcon />
              Find node
            </Button>
            <Button
              size="1"
              variant={focusMode ? 'soft' : 'surface'}
              color={focusMode ? undefined : 'gray'}
              aria-pressed={focusMode}
              onClick={() => setFocusMode((on) => !on)}
              title="Fade all but two steps around the selection (F)"
            >
              <TargetIcon />
              Focus
            </Button>
            {onOverview && (
              <Button
                size="1"
                variant="surface"
                color="gray"
                onClick={() => {
                  fitOverview.current = true
                  onOverview()
                }}
              >
                Collapse to overview
              </Button>
            )}
            {offerCollapseRegions && (
              <Button size="1" variant="surface" color="gray" onClick={onCollapseAll}>
                Collapse all regions
              </Button>
            )}
            {anyCollapsed && (
              <Button
                size="1"
                variant="surface"
                color="gray"
                aria-label="Expand all collapsed regions"
                onClick={onExpandAll}
              >
                Expand all
              </Button>
            )}
          </div>
          {findOpen && (
            <FindNode
              graph={graph}
              titles={titles ?? NO_TITLES}
              hiddenIn={layout.regionOf}
              onPick={pick}
              onClose={() => {
                setFindOpen(false)
                section.current?.focus()
              }}
            />
          )}
        </Panel>
        <Panel position="top-center">
          <div
            role="status"
            aria-live="polite"
            className={
              blocked && geometryHint
                ? 'rounded-(--radius-2) bg-(--amber-3) px-3 py-1.5 text-(length:--font-size-2) text-(--amber-12)'
                : activateNote !== null
                  ? 'rounded-(--radius-2) bg-(--gray-3) px-3 py-1.5 text-(length:--font-size-2) text-(--gray-12)'
                  : 'sr-only'
            }
          >
            {blocked && geometryHint ? geometryHint : (activateNote ?? '')}
          </div>
        </Panel>
      </ReactFlow>
    </section>
  )
}

/** The workflow as a pan-and-zoom graph. It edits nothing itself: with `edit`, it reports what the user does. */
export function WorkflowCanvas(props: WorkflowCanvasProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}
