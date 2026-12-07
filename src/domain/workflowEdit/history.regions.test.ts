import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { record, startHistory, undo } from '@/domain/workflowEdit/history'
import type { EditorState } from '@/domain/workflowEdit/state'

const definition: WorkflowDefinition = { id: 'w', nodes: [{ id: 'a', type: 'START' }], edges: [] }
const start: EditorState = { definition, positions: new Map() }

describe('record with region names', () => {
  it('records a change to the names alone as a step, and undo returns the names it replaced', () => {
    const named: EditorState = { ...start, regionNames: new Map([['a', 'First']]) }
    const recorded = record(startHistory(start, null), named, null, null)
    expect(recorded.past).toHaveLength(1)
    expect(recorded.present.state.regionNames?.get('a')).toBe('First')
    expect(undo(recorded).present.state.regionNames).toBeUndefined()
  })

  it('changes nothing when definition, positions and names are all the same objects', () => {
    const history = startHistory(start, null)
    expect(record(history, { ...start }, null, null)).toBe(history)
  })
})
