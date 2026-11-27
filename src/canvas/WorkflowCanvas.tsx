import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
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
import { canvasColorMode, toFlowEdges, toFlowNodes, type WorkflowFlowNode } from '@/canvas/canvasModel'
import { usePageDark } from '@/canvas/usePageDark'
import { NODE_KIND_STYLE } from '@/canvas/nodeStyle'
import { WorkflowEdgeView } from '@/canvas/WorkflowEdgeView'
import { WorkflowNodeView } from '@/canvas/WorkflowNodeView'

export interface WorkflowCanvasProps {
  graph: WorkflowGraph
  layout: WorkflowLayout
  selection: CanvasSelection
  onSelect: (s: CanvasSelection) => void
  /** Called for Enter on the element that is already selected, and for a double-click on a node. */
  onActivate?: (s: Chosen) => void
  /** Moves focus to the focusable node, or to the canvas, when it first shows. */
  autoFocus?: boolean
}

const NODE_TYPES = { workflow: WorkflowNodeView }
const EDGE_TYPES = { workflow: WorkflowEdgeView }
const ELEMENT = '.react-flow__node[data-id], .react-flow__edge[data-id]'

// React Flow's pan handler needs a browser event view that jsdom's user events don't carry, so tests keep it from
// starting on a node or edge. In the browser nothing carries the class and a drag anywhere pans.
const NO_PAN = import.meta.env.MODE === 'test' ? 'nopan' : undefined

// React Flow reports a container with no height (code 004) in the browser; jsdom has no layout, so tests drop it.
const onError: OnError | undefined =
  import.meta.env.MODE === 'test'
    ? (code, message) => {
        if (code !== '004') console.warn(message)
      }
    : undefined

function minimapColor(node: WorkflowFlowNode): string {
  const { color, solid } = NODE_KIND_STYLE[node.data.kind]
  return `var(--${color}-${solid ? 9 : 7})`
}

function Canvas({ graph, layout, selection, onSelect, onActivate, autoFocus }: WorkflowCanvasProps) {
  const { zoomIn, zoomOut, setViewport } = useReactFlow()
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
  const nodes = useMemo(() => toFlowNodes(graph, layout, current, focus, NO_PAN), [graph, layout, current, focus])
  const edges = useMemo(() => toFlowEdges(graph, layout, current, focus, NO_PAN), [graph, layout, current, focus])

  // Focuses once per mount: the canvas first, then, once React Flow has taken the nodes, the node that holds the roving
  // focus.
  const taken = useStore((s) => s.nodeLookup.size)
  const focusedNode = useRef(false)
  useEffect(() => {
    if (!autoFocus || focusedNode.current) return
    const root = section.current
    const node = root?.querySelector<HTMLElement>('[data-id][tabindex="0"]')
    ;(node ?? root)?.focus()
    // Later changes to the nodes never move focus again.
    focusedNode.current = node !== null && node !== undefined
  }, [autoFocus, taken])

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
    if (action === null) return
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

  return (
    <section
      ref={section}
      aria-label="Workflow canvas"
      tabIndex={-1}
      className="h-full w-full"
      onKeyDown={onKeyDown}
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
        nodesDraggable={false}
        nodesConnectable={false}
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

/** The workflow as a pan-and-zoom graph. Nothing in it edits the workflow. */
export function WorkflowCanvas(props: WorkflowCanvasProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}
