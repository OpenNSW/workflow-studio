import { describe, expect, it } from 'vitest'
import type { ArtifactRef } from '@/domain/artifacts/types'
import {
  setSelection,
  setViewState,
  tabAfterSelection,
  type ArtifactView,
  type StudioView,
} from '@/workspace/viewStack'

const ref: ArtifactRef = { bundle: 'b', kind: 'workflow', id: 'w', version: '' }
const workflow: ArtifactView = { screen: 'workflow', ref }
const task: ArtifactView = { screen: 'task', bundle: 'b', templateId: 't', kinds: ['task_template'] }
const node = { element: 'node' as const, index: 1, id: 'a' }
const edge = { element: 'edge' as const, index: 1, id: 'e' }

describe('tabAfterSelection with the Problems tab', () => {
  it('keeps the Problems tab for a chosen element and for a cleared selection', () => {
    expect(tabAfterSelection({ ...workflow, selection: null, tab: 'problems' }, node)).toBe('problems')
    expect(tabAfterSelection({ ...task, selection: node, tab: 'problems' }, edge)).toBe('problems')
    expect(tabAfterSelection({ ...task, selection: node, tab: 'problems' }, null)).toBe('problems')
  })
})

describe('tabAfterSelection', () => {
  it('opens Selection for any newly chosen element, a node or an edge, and for a different one', () => {
    expect(tabAfterSelection(task, edge)).toBe('selection')
    expect(tabAfterSelection({ ...task, selection: node, tab: 'task' }, { ...node, index: 2 })).toBe('selection')
    expect(tabAfterSelection({ ...task, selection: node, tab: 'task' }, { ...node, id: 'b' })).toBe('selection')
    expect(tabAfterSelection({ ...task, selection: node, tab: 'task' }, edge)).toBe('selection')
  })

  it('keeps the tab for an unchanged selection, and none when the view has none', () => {
    expect(tabAfterSelection({ ...workflow, selection: node, tab: 'add' }, { ...node })).toBe('add')
    expect(tabAfterSelection(workflow, null)).toBeUndefined()
    expect(tabAfterSelection({ ...task, selection: null }, null)).toBeUndefined()
  })

  it('goes back to Task when a task view’s selection is cleared, and stays on Selection in a workflow view', () => {
    expect(tabAfterSelection({ ...task, selection: node, tab: 'selection' }, null)).toBe('task')
    expect(tabAfterSelection({ ...workflow, selection: node, tab: 'add' }, null)).toBe('selection')
  })
})

describe('setViewState and setSelection', () => {
  const stack: StudioView[] = [{ screen: 'workspace' }, workflow, task]

  it('patches the selection and the tab together, leaving every other view alone', () => {
    const next = setViewState(stack, 1, { selection: node, tab: 'selection' })
    expect(next[1]).toEqual({ ...workflow, selection: node, tab: 'selection' })
    expect(next[0]).toBe(stack[0])
    expect(next[2]).toBe(stack[2])
  })

  it('setSelection sets only the selection', () => {
    expect(setSelection(stack, 2, edge)[2]).toEqual({ ...task, selection: edge })
    expect(setSelection(stack, 0, edge)).toEqual(stack)
  })
})
