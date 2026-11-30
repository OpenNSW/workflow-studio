import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import {
  canvasKeyAction,
  focusOrder,
  moveFocus,
  selectionKey,
  selectionOfKey,
  type CanvasKeyAction,
} from '@/canvas/graph/selection'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'a', type: 'START' },
    { id: 'b', type: 'END' },
  ],
  edges: [
    { id: 'e0', source_id: 'a', target_id: 'b' },
    { id: 'gone', source_id: 'a', target_id: 'missing' },
    { id: 'e2', source_id: 'a', target_id: 'b' },
  ],
}
const graph = buildWorkflowGraph(definition)
const mods = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }

describe('canvasKeyAction', () => {
  const cases: [string, CanvasKeyAction][] = [
    ['ArrowRight', 'next'],
    ['ArrowDown', 'next'],
    ['ArrowLeft', 'previous'],
    ['ArrowUp', 'previous'],
    ['Home', 'first'],
    ['End', 'last'],
    [' ', 'select'],
    ['Enter', 'activate'],
    ['Escape', 'clear'],
    ['+', 'zoom-in'],
    ['=', 'zoom-in'],
    ['-', 'zoom-out'],
    ['0', 'fit'],
  ]
  it.each(cases)('maps %j to %s', (key, action) => {
    expect(canvasKeyAction({ key, ...mods })).toBe(action)
  })

  it('returns null for other keys and for Ctrl, Meta or Alt', () => {
    expect(canvasKeyAction({ key: 'a', ...mods })).toBeNull()
    expect(canvasKeyAction({ key: 'toString', ...mods })).toBeNull()
    for (const held of ['ctrlKey', 'metaKey', 'altKey'] as const) {
      expect(canvasKeyAction({ key: 'ArrowRight', ...mods, [held]: true })).toBeNull()
    }
  })

  it('ignores Shift only for +', () => {
    expect(canvasKeyAction({ key: '+', ...mods, shiftKey: true })).toBe('zoom-in')
    expect(canvasKeyAction({ key: 'ArrowRight', ...mods, shiftKey: true })).toBeNull()
  })
})

describe('focusOrder and moveFocus', () => {
  const order = focusOrder(graph)

  it('lists drawn nodes in file order, then drawn edges with the dangling edge at its file index', () => {
    expect(order.map(selectionKey)).toEqual(['n0', 'n1', 'e0', 'e1', 'e2'])
  })

  it('leaves out an edge whose both ends are missing, and a dangling edge the layout does not route', () => {
    const both = buildWorkflowGraph({
      ...definition,
      edges: [...definition.edges, { id: 'lost', source_id: 'x', target_id: 'y' }],
    })
    expect(focusOrder(both).map(selectionKey)).toEqual(['n0', 'n1', 'e0', 'e1', 'e2'])
    const unrouted = {
      hidden: new Set<number>(),
      regionOf: new Map<number, number>(),
      regionBoxes: [],
      routes: new Map([
        [0, {}],
        [2, {}],
      ]),
    }
    expect(focusOrder(graph, unrouted as never).map(selectionKey)).toEqual(['n0', 'n1', 'e0', 'e2'])
  })

  it('moves by one, clamping at both ends', () => {
    expect(moveFocus(order, order[0], 'next')).toEqual(order[1])
    expect(moveFocus(order, order[4], 'next')).toEqual(order[4])
    expect(moveFocus(order, order[0], 'previous')).toEqual(order[0])
    expect(moveFocus(order, order[2], 'previous')).toEqual(order[1])
    expect(moveFocus(order, order[1], 'first')).toEqual(order[0])
    expect(moveFocus(order, order[1], 'last')).toEqual(order[4])
  })

  it('starts from the first element when nothing has focus, and keeps focus for other actions', () => {
    expect(moveFocus(order, null, 'next')).toEqual(order[0])
    expect(moveFocus(order, order[1], 'select')).toEqual(order[1])
    expect(moveFocus([], null, 'next')).toBeNull()
  })
})

describe('selectionOfKey', () => {
  it('names the drawn node or edge a key points at', () => {
    expect(selectionOfKey(graph, 'n1')).toEqual({ element: 'node', index: 1, id: 'b' })
    expect(selectionOfKey(graph, 'e2')).toEqual({ element: 'edge', index: 2, id: 'e2' })
  })

  it('names a dangling edge too', () => {
    expect(selectionOfKey(graph, 'e1')).toEqual({ element: 'edge', index: 1, id: 'gone' })
  })

  it('gives null for an unknown index or a malformed key', () => {
    expect(selectionOfKey(graph, 'n9')).toBeNull()
    expect(selectionOfKey(graph, 'x1')).toBeNull()
    expect(selectionOfKey(graph, 'n')).toBeNull()
  })
})
