// @vitest-environment node
// Acceptance tests for #5 (edit workflows), unit layer: the undo history and the editor state helpers.
// Fixture: test/fixtures/acceptance/workspace-npqs-apply (see SOURCES.md there), opened over a memory store.
import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import type { NodePosition } from '@/domain/editorMeta'
import { jsonEqual, type JsonValue } from '@/domain/json/parse'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { centresOf } from '@/canvas/graph/placement'
import {
  fillPositions,
  isDirty,
  samePositions,
  selectionForPointer,
  type EditSelection,
  type EditorState,
} from '@/domain/workflowEdit/state'
import { deleteNode, moveNode, setEdgeCondition, setWorkflowName, type EditOutcome } from '@/domain/workflowEdit/ops'
import {
  HISTORY_LIMIT,
  breakCoalescing,
  canRedo,
  canUndo,
  record,
  redo,
  startHistory,
  undo,
  type EditHistory,
} from '@/domain/workflowEdit/history'

async function loadedState(): Promise<EditorState> {
  const ws = await openWorkspace(createMemoryStore(fixtureFiles('workspace-npqs-apply')))
  const a = findArtifact(ws, { bundle: 'tnsw', kind: 'workflow', id: 'npqs-apply-phyto-cert' })
  if (a?.model?.kind !== 'workflow') throw new Error('npqs-apply-phyto-cert is not a loaded workflow')
  const definition = a.model.value
  // The editor fills every drawn node's position when it opens (no layout file in this fixture).
  const positions = fillPositions(new Map(), centresOf(layoutWorkflow(buildWorkflowGraph(definition))))
  return { definition, positions }
}

function ok(outcome: EditOutcome): Extract<EditOutcome, { ok: true }> {
  if (!outcome.ok) throw new Error(`refused: ${outcome.refusal.code}: ${outcome.refusal.message}`)
  return outcome
}

const json = (d: WorkflowDefinition): JsonValue => d as unknown as JsonValue
const indexOf = (d: WorkflowDefinition, id: string, of: 'nodes' | 'edges') => d[of].findIndex((x) => x.id === id)

/** Applies an op to the present state and records it, the way the editor does. */
function step(h: EditHistory, op: (s: EditorState) => EditOutcome, key?: string): EditHistory {
  const out = ok(op(h.present.state))
  return record(h, out.state, out.selection, h.present.selection, key)
}

describe('AT-5: undo and redo', () => {
  it('AT-5: move, condition, delete; 3 undos give the loaded state (clean); 3 redos give the edited state', async () => {
    const loaded = await loadedState()
    let h = startHistory(loaded, null)
    const start = loaded.positions.get('start')!
    h = step(h, (s) => moveNode(s, indexOf(s.definition, 'start', 'nodes'), { x: start.x + 40, y: start.y + 30 }))
    h = step(h, (s) => setEdgeCondition(s, indexOf(s.definition, 'e_approve', 'edges'), "reviewerform.ok == 'yes'"))
    h = step(h, (s) => deleteNode(s, indexOf(s.definition, 'officer_review', 'nodes')))
    const edited = h.present.state
    expect(edited.definition.nodes.map((n) => n.id)).not.toContain('officer_review')
    expect(isDirty(edited, loaded)).toBe(true)

    for (let i = 0; i < 3; i++) {
      expect(canUndo(h)).toBe(true)
      h = undo(h)
    }
    expect(canUndo(h)).toBe(false)
    expect(jsonEqual(json(h.present.state.definition), json(loaded.definition))).toBe(true)
    expect(samePositions(h.present.state.positions, loaded.positions)).toBe(true)
    expect(h.present.state.positions.get('start')).toEqual(start)
    expect(isDirty(h.present.state, loaded)).toBe(false)

    for (let i = 0; i < 3; i++) {
      expect(canRedo(h)).toBe(true)
      h = redo(h)
    }
    expect(canRedo(h)).toBe(false)
    expect(jsonEqual(json(h.present.state.definition), json(edited.definition))).toBe(true)
    expect(samePositions(h.present.state.positions, edited.positions)).toBe(true)
    expect(h.present.state.positions.get('start')).toEqual({ x: start.x + 40, y: start.y + 30 })
    expect(isDirty(h.present.state, loaded)).toBe(true)
  })
})

describe('AT-D5: coalescing, selections per entry, pointers and filled positions', () => {
  it('AT-D5: moves with one coalesce key are one step; breakCoalescing (as on save) starts a new one', async () => {
    const loaded = await loadedState()
    const i = indexOf(loaded.definition, 'end', 'nodes')
    const at = loaded.positions.get('end')!
    const key = `move:${i}:end`
    let h = startHistory(loaded, null)
    h = step(h, (s) => moveNode(s, i, { x: at.x + 10, y: at.y }), key)
    h = step(h, (s) => moveNode(s, i, { x: at.x + 20, y: at.y }), key)
    expect(h.past).toHaveLength(1)
    h = breakCoalescing(h)
    h = step(h, (s) => moveNode(s, i, { x: at.x + 30, y: at.y }), key)
    expect(h.past).toHaveLength(2)
    h = undo(h)
    expect(h.present.state.positions.get('end')).toEqual({ x: at.x + 20, y: at.y })
    h = undo(h)
    expect(h.present.state.positions.get('end')).toEqual(at)
  })

  it('AT-D5: undo breaks coalescing, so a move with the same key after undo and redo is its own step', async () => {
    const loaded = await loadedState()
    const i = indexOf(loaded.definition, 'end', 'nodes')
    const at = loaded.positions.get('end')!
    const key = `move:${i}:end`
    let h = startHistory(loaded, null)
    h = step(h, (s) => moveNode(s, i, { x: at.x + 10, y: at.y }), key)
    h = redo(undo(h))
    h = step(h, (s) => moveNode(s, i, { x: at.x + 20, y: at.y }), key)
    h = undo(h)
    expect(h.present.state.positions.get('end')).toEqual({ x: at.x + 10, y: at.y })
  })

  it('AT-D5: an entry restores the selection it was recorded with', async () => {
    const loaded = await loadedState()
    const before: EditSelection = { element: 'edge', index: 3, id: 'e_approve' }
    let h = startHistory(loaded, before)
    const out = ok(setWorkflowName(loaded, 'Renamed'))
    const after: EditSelection = null
    h = record(h, out.state, after, before)
    expect(h.present.selection).toBeNull()
    h = undo(h)
    expect(h.present.selection).toEqual(before)
    h = redo(h)
    expect(h.present.selection).toBeNull()
  })

  it('AT-D5: recording the same state objects adds no entry; the history keeps at most HISTORY_LIMIT steps', async () => {
    const loaded = await loadedState()
    const h = startHistory(loaded, null)
    expect(record(h, loaded, null, null)).toBe(h)
    expect(setWorkflowName(loaded, loaded.definition.name ?? '')).toMatchObject({ ok: true })
    const same = ok(setWorkflowName(loaded, loaded.definition.name ?? ''))
    expect(same.state.definition).toBe(loaded.definition)
    expect(same.state.positions).toBe(loaded.positions)

    let long = startHistory(loaded, null)
    for (let n = 1; n <= HISTORY_LIMIT + 5; n++) long = step(long, (s) => setWorkflowName(s, `Name ${n}`))
    expect(long.past).toHaveLength(HISTORY_LIMIT)
  })

  it('AT-D5: selectionForPointer maps node and edge pointers to selections', async () => {
    const { definition } = await loadedState()
    expect(selectionForPointer(definition, '/nodes/2/id')).toEqual({ element: 'node', index: 2, id: 'officer_review' })
    expect(selectionForPointer(definition, '/edges/1/source_id')).toEqual({ element: 'edge', index: 1, id: 'e2' })
    expect(selectionForPointer(definition, '/name')).toBeNull()
    expect(selectionForPointer(definition, '/nodes/99/id')).toBeNull()
  })

  it('AT-D5: fillPositions keeps stored entries (with extra) and fills the rest from the centres', () => {
    const stored = new Map<string, NodePosition>([['a', { x: 1, y: 2, extra: { pinned: true } }]])
    const centres = new Map([
      ['a', { x: 50, y: 60 }],
      ['b', { x: 70, y: 80 }],
    ])
    const filled = fillPositions(stored, centres)
    expect(filled.get('a')).toEqual({ x: 1, y: 2, extra: { pinned: true } })
    expect(filled.get('b')).toEqual({ x: 70, y: 80 })
    expect(filled.size).toBe(2)
    expect(samePositions(filled, new Map(filled))).toBe(true)
    expect(samePositions(filled, stored)).toBe(false)
  })
})
