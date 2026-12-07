import type { EditSelection, EditorState } from '@/domain/workflowEdit/state'

export const HISTORY_LIMIT = 500

export interface HistoryEntry {
  state: EditorState
  /** The selection to show when this entry becomes present. */
  selection: EditSelection
}

export interface EditHistory {
  past: readonly HistoryEntry[]
  present: HistoryEntry
  future: readonly HistoryEntry[]
  /** The key of the last recorded edit, while further edits with the same key replace it. */
  coalesceKey: string | null
}

export function startHistory(state: EditorState, selection: EditSelection): EditHistory {
  return { past: [], present: { state, selection }, future: [], coalesceKey: null }
}

/**
 * Makes `next` the present state. The state it replaces goes to the past with `selectionBefore`; the new entry holds
 * `selectionAfter`. An edit with the same non-null `coalesceKey` as the last one replaces the present entry instead of
 * adding a step. A `next` that shares the present definition, positions, region names and region extras objects changes nothing.
 */
export function record(
  h: EditHistory,
  next: EditorState,
  selectionAfter: EditSelection,
  selectionBefore: EditSelection,
  coalesceKey?: string,
): EditHistory {
  const now = h.present.state
  if (
    next.definition === now.definition &&
    next.positions === now.positions &&
    next.regionNames === now.regionNames &&
    next.regionExtras === now.regionExtras
  ) {
    return h
  }
  const key = coalesceKey ?? null
  if (key !== null && key === h.coalesceKey) {
    return { ...h, present: { state: next, selection: selectionAfter }, future: [] }
  }
  const past = [...h.past, { state: now, selection: selectionBefore }]
  return {
    past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past,
    present: { state: next, selection: selectionAfter },
    future: [],
    coalesceKey: key,
  }
}

/** The next edit starts a new step even if it has the last edit's key. */
export function breakCoalescing(h: EditHistory): EditHistory {
  return h.coalesceKey === null ? h : { ...h, coalesceKey: null }
}

export function undo(h: EditHistory): EditHistory {
  const previous = h.past[h.past.length - 1]
  if (previous === undefined) return h
  return { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future], coalesceKey: null }
}

export function redo(h: EditHistory): EditHistory {
  const [next, ...rest] = h.future
  if (next === undefined) return h
  return { past: [...h.past, h.present], present: next, future: rest, coalesceKey: null }
}

export const canUndo = (h: EditHistory): boolean => h.past.length > 0
export const canRedo = (h: EditHistory): boolean => h.future.length > 0
