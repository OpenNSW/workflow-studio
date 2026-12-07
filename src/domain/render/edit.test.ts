import { describe, expect, it } from 'vitest'
import { addSection, addState, removeSection, removeState, renameSection, setStateActions } from '@/domain/render/edit'
import { StudioError } from '@/domain/storage'
import type { JsonValue } from '@/domain/json/parse'

type Obj = { [k: string]: JsonValue }

const config = (): Obj => ({
  title: 'T',
  sections: { a: { projector: 'FORM' }, b: { projector: 'RAW' } },
  layouts: { main: ['b', 'a'], other: 'not a list' },
  states: { PENDING_USER: { actions: [{ command: 'submit', x: 1 }, { command: 'save' }], order: ['a'] } },
})

const code = (f: () => unknown) => {
  try {
    f()
  } catch (e) {
    return e instanceof StudioError ? e.code : 'other'
  }
  return 'none'
}

describe('sections', () => {
  it('addSection appends, leaves layouts alone and refuses an empty or present key', () => {
    const next = addSection(config(), 'c', { projector: 'RAW' })
    expect(Object.keys(next.sections as Obj)).toEqual(['a', 'b', 'c'])
    expect(next.layouts).toEqual(config().layouts)
    expect(code(() => addSection(config(), '', {}))).toBe('invalid_value')
    expect(code(() => addSection(config(), 'a', {}))).toBe('invalid_value')
  })

  it('addSection creates `sections` when it is absent', () => {
    expect(addSection({ title: 'T' }, 'a', {})).toEqual({ title: 'T', sections: { a: {} } })
  })

  it('removeSection drops the key from sections and from each layout list, keeping non-lists', () => {
    const next = removeSection(config(), 'a')
    expect(Object.keys(next.sections as Obj)).toEqual(['b'])
    expect(next.layouts).toEqual({ main: ['b'], other: 'not a list' })
  })

  it('renameSection renames in place and in layouts, and accepts an unchanged key', () => {
    const next = renameSection(config(), 'a', 'z')
    expect(Object.keys(next.sections as Obj)).toEqual(['z', 'b'])
    expect((next.layouts as Obj).main).toEqual(['b', 'z'])
    expect(renameSection(config(), 'a', 'a')).toEqual(config())
    expect(code(() => renameSection(config(), 'a', 'b'))).toBe('invalid_value')
    expect(code(() => renameSection(config(), 'nope', 'x'))).toBe('invalid_value')
  })
})

describe('states', () => {
  it('addState adds an empty actions list and refuses an empty or present state', () => {
    expect((addState(config(), 'ON_HOLD').states as Obj).ON_HOLD).toEqual({ actions: [] })
    expect(code(() => addState(config(), 'PENDING_USER'))).toBe('invalid_value')
    expect(code(() => addState(config(), ''))).toBe('invalid_value')
  })

  it('removeState removes only that state', () => {
    expect(removeState(config(), 'PENDING_USER').states).toEqual({})
  })

  it('setStateActions retypes a command in place, keeping the action’s other members', () => {
    const next = setStateActions(config(), 'PENDING_USER', ['send', 'save'])
    const state = (next.states as Obj).PENDING_USER as Obj
    expect(state.actions).toEqual([{ command: 'send', x: 1 }, { command: 'save' }])
    expect(state.order).toEqual(['a'])
    expect(Object.keys(state)).toEqual(['actions', 'order'])
  })

  it('setStateActions appends a new command and removes the action that is gone', () => {
    const appended = setStateActions(config(), 'PENDING_USER', ['submit', 'save', 'cancel'])
    expect(((appended.states as Obj).PENDING_USER as Obj).actions).toEqual([
      { command: 'submit', x: 1 },
      { command: 'save' },
      { command: 'cancel' },
    ])
    const removed = setStateActions(config(), 'PENDING_USER', ['save'])
    expect(((removed.states as Obj).PENDING_USER as Obj).actions).toEqual([{ command: 'save' }])
  })

  it('setStateActions leaves an action that has no command, or isn’t an object, as it was', () => {
    const odd: Obj = { states: { S: { actions: [5, { label: 'x' }, { command: 'a' }] } } }
    const retyped = setStateActions(odd, 'S', [5, { label: 'x' }, 'b'])
    expect(((retyped.states as Obj).S as Obj).actions).toEqual([5, { label: 'x' }, { command: 'b' }])
    const removed = setStateActions(odd, 'S', [5, { label: 'x' }])
    expect(((removed.states as Obj).S as Obj).actions).toEqual([5, { label: 'x' }])
  })

  it('setStateActions creates the state when it is absent', () => {
    expect((setStateActions({}, 'X', ['go']).states as Obj).X).toEqual({ actions: [{ command: 'go' }] })
  })
})
