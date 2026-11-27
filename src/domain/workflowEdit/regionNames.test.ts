import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { renameNode, renameRegion, deleteNode, type EditOutcome } from '@/domain/workflowEdit/ops'
import { isDirty, layoutPartNeeded, sameRegionNames, type EditorState } from '@/domain/workflowEdit/state'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'fan_split', type: 'GATEWAY', gateway_type: 'BATCH_SPLIT', name: 'Per item' },
    { id: 'work', type: 'TASK' },
    { id: 'fan_join', type: 'GATEWAY', gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 'fan_split' } },
    { id: 'end', type: 'END' },
  ],
  edges: [
    { id: 'e1', source_id: 'start', target_id: 'fan_split' },
    { id: 'e2', source_id: 'fan_split', target_id: 'work' },
    { id: 'e3', source_id: 'work', target_id: 'fan_join' },
    { id: 'e4', source_id: 'fan_join', target_id: 'end' },
  ],
}
const saved: EditorState = { definition, positions: new Map() }

function state(outcome: EditOutcome): EditorState {
  if (!outcome.ok) throw new Error(outcome.refusal.message)
  return outcome.state
}

describe('renameRegion', () => {
  it('stores a trimmed name by split id and selects the split', () => {
    const outcome = renameRegion(saved, 1, '  Fan  ')
    expect(outcome.ok && outcome.selection).toEqual({ element: 'node', index: 1, id: 'fan_split' })
    expect(state(outcome).regionNames?.get('fan_split')).toBe('Fan')
  })

  it('an empty or default name removes the entry; an unchanged name returns the same state', () => {
    const named = state(renameRegion(saved, 1, 'Fan'))
    expect(state(renameRegion(named, 1, '')).regionNames?.size).toBe(0)
    expect(state(renameRegion(named, 1, 'Per item')).regionNames?.size).toBe(0)
    expect(state(renameRegion(named, 1, 'Fan'))).toBe(named)
    expect(state(renameRegion(saved, 1, 'Per item'))).toBe(saved)
  })

  it('refuses a node that starts no region', () => {
    for (const index of [0, 2, 3, 40, -1]) {
      const outcome = renameRegion(saved, index, 'x')
      expect(outcome.ok).toBe(false)
      if (!outcome.ok) expect(outcome.refusal.code).toBe('invalid_value')
    }
  })

  it('a rename of the split re-keys the name; deleting another node keeps it', () => {
    const named = state(renameRegion(saved, 1, 'Fan'))
    expect(state(renameNode(named, 1, 'fan_out')).regionNames?.get('fan_out')).toBe('Fan')
    expect(state(deleteNode(named, 2)).regionNames?.get('fan_split')).toBe('Fan')
  })

  it('a rename onto a stale key does not keep the stale name', () => {
    const stale: EditorState = {
      ...saved,
      regionNames: new Map([
        ['fan_split', 'Fan'],
        ['other', 'Stale'],
      ]),
    }
    const renamed = state(renameNode(stale, 1, 'other_x'))
    expect([...(renamed.regionNames ?? [])]).toEqual([
      ['other_x', 'Fan'],
      ['other', 'Stale'],
    ])
  })
})

describe('region names in the editor state', () => {
  it('sameRegionNames treats a missing map as empty', () => {
    expect(sameRegionNames(undefined, new Map())).toBe(true)
    expect(sameRegionNames(new Map([['a', 'A']]), new Map([['a', 'B']]))).toBe(false)
    expect(sameRegionNames(new Map([['a', 'A']]), new Map())).toBe(false)
  })

  it('a name makes the state dirty and needs the layout part', () => {
    const named = state(renameRegion(saved, 1, 'Fan'))
    expect(isDirty(named, saved)).toBe(true)
    expect(layoutPartNeeded(named, saved)).toBe(true)
    expect(isDirty(saved, saved)).toBe(false)
  })
})
