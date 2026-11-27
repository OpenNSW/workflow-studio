import { describe, expect, it } from 'vitest'
import { breakCoalescing, canRedo, canUndo, record, redo, startHistory, undo } from '@/domain/workflowEdit/history'
import type { EditorState } from '@/domain/workflowEdit/state'

const state = (name: string): EditorState => ({
  definition: { id: 'w', name, nodes: [], edges: [] },
  positions: new Map(),
})

describe('history', () => {
  it('drops the redo steps when a new edit is recorded', () => {
    let h = startHistory(state('a'), null)
    h = record(h, state('b'), null, null)
    h = undo(h)
    expect(canRedo(h)).toBe(true)
    h = record(h, state('c'), null, null)
    expect(canRedo(h)).toBe(false)
    expect(h.present.state.definition.name).toBe('c')
  })

  it('changes nothing for an undo or redo with nothing to go to', () => {
    const h = startHistory(state('a'), null)
    expect(canUndo(h)).toBe(false)
    expect(undo(h)).toBe(h)
    expect(redo(h)).toBe(h)
  })

  it('keeps one step for edits with one key, and drops redo steps while coalescing', () => {
    let h = startHistory(state('a'), null)
    h = record(h, state('b'), null, null, 'k')
    h = undo(h)
    h = record(h, state('c'), null, null, 'k')
    h = record(h, state('d'), null, null, 'k')
    expect(h.past).toHaveLength(1)
    expect(canRedo(h)).toBe(false)
  })

  it('does not coalesce edits with different keys, or none', () => {
    let h = startHistory(state('a'), null)
    h = record(h, state('b'), null, null, 'x')
    h = record(h, state('c'), null, null, 'y')
    h = record(h, state('d'), null, null)
    h = record(h, state('e'), null, null)
    expect(h.past).toHaveLength(4)
  })

  it('breakCoalescing returns the same history when there is nothing to break', () => {
    const h = startHistory(state('a'), null)
    expect(breakCoalescing(h)).toBe(h)
  })
})
