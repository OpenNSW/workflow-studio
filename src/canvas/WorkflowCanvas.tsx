import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import {
  Background,
  BackgroundVariant,
  ControlButton,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
  type Connection,
  type OnError,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { EnterFullScreenIcon } from '@radix-ui/react-icons'
import { useThemeContext } from '@radix-ui/themes'
import { CANVAS_MIN_ZOOM, fitViewport, openingViewport, type WorkflowLayout } from '@/canvas/graph/layout'
import {
  canvasKeyAction,
  focusOrder,
  moveFocus,
  reconcileSelection,
  selectionKey,
  selectionOfKey,
  type CanvasSelection,
  type Chosen,
} from '@/canvas/graph/selection'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { editKeyAction, type EditKeyAction } from '@/canvas/graph/editKeys'
import type { Centre } from '@/domain/workflowEdit/state'
import { canvasColorMode, toFlowEdges, toFlowNodes, type WorkflowFlowNode } from '@/canvas/canvasModel'
import { usePageDark } from '@/canvas/usePageDark'
import { NODE_KIND_STYLE } from '@/canvas/nodeStyle'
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
  /** Called for Enter on the element that is already selected, and for a double-click on a node. */
  onActivate?: (s: Chosen) => void
  /** Moves focus to the focusable node, or to the canvas, when it first shows. */
  autoFocus?: boolean
  /** Turns on dragging, connecting, the editing keys and palette drops. */
  edit?: CanvasEditHandlers
  /**
   * Moves the roving focus to this element and pans it into view. DOM focus follows only when it is inside the canvas or
   * lost, so a request made from the palette leaves focus there.
   */
  focusRequest?: Chosen | null
}

const NODE_TYPES = { workflow: WorkflowNodeView }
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

/** Where an element sits in flow coordinates: a node's centre, an edge's label point. */
function centreOfElement(layout: WorkflowLayout, chosen: Chosen): Centre | null {
  if (chosen.element === 'node') {
    const box = layout.byIndex.get(chosen.index)
    return box ? { x: box.x, y: box.y } : null
  }
  return layout.routes.get(chosen.index)?.label ?? null
}

function minimapColor(node: WorkflowFlowNode): string {
  const { color, solid } = NODE_KIND_STYLE[node.data.kind]
  return `var(--${color}-${solid ? 9 : 7})`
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
}: WorkflowCanvasProps) {
  const { zoomIn, zoomOut, setViewport, setCenter, getViewport, screenToFlowPosition } = useReactFlow()
  const width = useStore((s) => s.width)
  const height = useStore((s) => s.height)
  const { appearance } = useThemeContext()
  const pageDark = usePageDark()
  const section = useRef<HTMLElement>(null)
  const opened = useRef(false)
  const [rawFocus, setRawFocus] = useState<CanvasSelection>(selection)
  const order = useMemo(() => focusOrder(graph), [graph])
  const current = reconcileSelection(graph, selection)
  const focus = reconcileSelection(graph, rawFocus) ?? order[0] ?? null
  const nodes = useMemo(
    () => toFlowNodes(graph, layout, { selection: current, focus, className: NO_PAN }),
    [graph, layout, current, focus],
  )
  const edges = useMemo(
    () => toFlowEdges(graph, layout, { selection: current, focus, className: NO_PAN }),
    [graph, layout, current, focus],
  )
  const editing = edit !== undefined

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
    const element = root.querySelector<HTMLElement>(`[data-id="${selectionKey(want)}"]`)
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
    if (opened.current) return
    const view = openingViewport(graph, layout, { width, height })
    if (view === null) return
    opened.current = true
    void setViewport(view)
  }, [graph, layout, width, height, setViewport])

  function fitWhole() {
    const view = fitViewport(layout, { width, height })
    if (view !== null) void setViewport(view, { duration: 200 })
  }

  function elementOf(target: EventTarget): Chosen | null {
    const found = target instanceof Element ? target.closest(ELEMENT) : null
    return found ? selectionOfKey(graph, found.getAttribute('data-id') ?? '') : null
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const action = canvasKeyAction(event.nativeEvent)
    if (action === null) {
      const editAction = edit ? editKeyAction(event.nativeEvent) : null
      const target = editAction ? elementOf(event.target) : null
      if (edit && editAction && target) {
        event.preventDefault()
        edit.onEditKey(editAction, target)
      }
      return
    }
    const from = elementOf(event.target)
    switch (action) {
      case 'next':
      case 'previous':
      case 'first':
      case 'last': {
        if (from === null) return
        event.preventDefault()
        const to = moveFocus(order, from, action)
        if (to === null) return
        section.current?.querySelector<HTMLElement>(`[data-id="${selectionKey(to)}"]`)?.focus()
        return
      }
      case 'select':
      case 'activate': {
        if (from === null) return
        event.preventDefault()
        const selected = current !== null && selectionKey(current) === selectionKey(from)
        if (action === 'activate' && selected) onActivate?.(from)
        else onSelect(from)
        return
      }
      case 'clear':
        onSelect(null)
        return
      case 'zoom-in':
        void zoomIn()
        return
      case 'zoom-out':
        void zoomOut()
        return
      case 'fit':
        fitWhole()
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
        nodesDraggable={editing}
        nodesConnectable={editing}
        disableKeyboardA11y={editing}
        elementsSelectable={false}
        deleteKeyCode={null}
        zoomOnDoubleClick={false}
        onlyRenderVisibleElements={false}
        colorMode={canvasColorMode(appearance, pageDark)}
        attributionPosition="bottom-center"
        onError={onError}
        onNodeClick={(_, node) => onSelect(selectionOfKey(graph, node.id))}
        onEdgeClick={(_, edge) => onSelect(selectionOfKey(graph, edge.id))}
        onNodeDoubleClick={(_, node) => {
          const chosen = selectionOfKey(graph, node.id)
          onSelect(chosen)
          if (chosen !== null) onActivate?.(chosen)
        }}
        onPaneClick={() => onSelect(null)}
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
        <MiniMap
          pannable
          zoomable
          ariaLabel="Workflow overview"
          nodeColor={minimapColor}
          nodeStrokeWidth={0}
          maskColor="rgb(0 0 0 / 0.06)"
          style={{ width: 180, height: 110, borderRadius: 'var(--radius-3)', border: '1px solid var(--gray-a5)' }}
        />
        <Controls showInteractive={false} showFitView={false} position="bottom-left">
          <ControlButton onClick={fitWhole} title="Fit view" aria-label="fit view">
            <EnterFullScreenIcon />
          </ControlButton>
        </Controls>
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
