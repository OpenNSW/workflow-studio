import { describe, expect, it } from 'vitest'
import {
  assertNever,
  backTo,
  breadcrumbTrail,
  openView,
  setSelection,
  viewFor,
  viewKey,
  type StudioView,
} from '@/workspace/viewStack'

const workspace: StudioView = { screen: 'workspace' }
const workflow: StudioView = { screen: 'workflow', ref: { bundle: 'b', kind: 'workflow', id: 'w', version: '' } }

describe('viewStack', () => {
  it('opens a view on top without changing the stack it was given', () => {
    const stack = [workspace]
    expect(openView(stack, workflow)).toEqual([workspace, workflow])
    expect(stack).toEqual([workspace])
  })

  it('goes back to the view at a depth, keeping it', () => {
    expect(backTo([workspace, workflow, workflow], 1)).toEqual([workspace, workflow])
    expect(backTo([workspace, workflow], 0)).toEqual([workspace])
  })

  it('keeps the first view for a depth below zero and the whole stack for one past the end', () => {
    expect(backTo([workspace, workflow], -3)).toEqual([workspace])
    expect(backTo([workspace, workflow], 9)).toEqual([workspace, workflow])
    expect(backTo([], 0)).toEqual([])
  })
})

const ref = (bundle: string, id: string) => ({ bundle, kind: 'workflow', id, version: '' })

describe('viewFor', () => {
  it('builds a task or workflow view and records the origin only when there is one', () => {
    const from = { workflow: ref('b', 'w'), nodeId: 'n' }
    const task = { screen: 'task' as const, bundle: 'b', templateId: 't', kinds: ['task_template' as const] }
    expect(viewFor(task, from)).toEqual({ ...task, from })
    expect(viewFor(task, null)).toEqual(task)
    expect(viewFor({ screen: 'workflow', ref: ref('b', 'x') }, from)).toEqual({
      screen: 'workflow',
      ref: ref('b', 'x'),
      from,
    })
  })
})

describe('setSelection', () => {
  const selection = { element: 'node' as const, index: 0, id: 'a' }

  it('sets the selection of one view and leaves the others', () => {
    const stack: StudioView[] = [workspace, workflow, workflow]
    const next = setSelection(stack, 2, selection)
    expect(next[1]).toBe(workflow)
    expect(next[2]).toEqual({ ...workflow, selection })
    expect(stack[2]).toBe(workflow)
  })

  it('clears a selection with null', () => {
    expect(setSelection([workspace, { ...workflow, selection }], 1, null)[1]).toMatchObject({ selection: null })
  })

  it('changes nothing for the workspace view or a depth past the end', () => {
    expect(setSelection([workspace, workflow], 0, selection)).toEqual([workspace, workflow])
    expect(setSelection([workspace, workflow], 5, selection)).toEqual([workspace, workflow])
  })
})

describe('breadcrumbTrail', () => {
  it('is empty on the workspace screen', () => {
    expect(breadcrumbTrail([workspace])).toEqual([])
  })

  it('starts with the first view’s bundle, which goes back to the workspace', () => {
    expect(breadcrumbTrail([workspace, { screen: 'workflow', ref: ref('b', 'w') }])).toEqual([
      { label: 'b', depth: 0 },
      { label: 'w', depth: 1 },
    ])
  })

  it('labels a task by the node it was opened from, or by its template when opened directly', () => {
    const task = { screen: 'task' as const, bundle: 'b', templateId: 't', kinds: ['task_template' as const] }
    const from = { workflow: ref('b', 'w'), nodeId: 'n' }
    expect(breadcrumbTrail([workspace, { screen: 'workflow', ref: ref('b', 'w') }, { ...task, from }]).at(-1)).toEqual({
      label: 'n (t)',
      depth: 2,
    })
    expect(breadcrumbTrail([workspace, { screen: 'workflow', ref: ref('b', 'w') }, task]).at(-1)).toEqual({
      label: 't',
      depth: 2,
    })
  })

  it('adds the origin node of a workflow and a plain label where the bundle changes', () => {
    const stack: StudioView[] = [
      workspace,
      { screen: 'workflow', ref: ref('a', 'w') },
      { screen: 'workflow', ref: ref('z', 'x'), from: { workflow: ref('a', 'w'), nodeId: 'n' } },
    ]
    expect(breadcrumbTrail(stack)).toEqual([
      { label: 'a', depth: 0 },
      { label: 'w', depth: 1 },
      { label: 'n', depth: 1 },
      { label: 'z', depth: null },
      { label: 'x', depth: 2 },
    ])
  })

  it('adds no bundle label while the bundle stays the same', () => {
    const stack: StudioView[] = [
      workspace,
      { screen: 'workflow', ref: ref('a', 'w') },
      { screen: 'workflow', ref: ref('a', 'x'), from: { workflow: ref('a', 'w'), nodeId: 'n' } },
    ]
    expect(breadcrumbTrail(stack).map((c) => c.label)).toEqual(['a', 'w', 'n', 'x'])
  })
})

describe('viewKey', () => {
  it('names what a view shows, whatever its place in the stack or selection', () => {
    const task = { screen: 'task' as const, bundle: 'b', templateId: 't', kinds: ['task_template' as const] }
    expect(viewKey(workspace)).toBe('workspace')
    expect(viewKey(task)).toBe('task:b\0t')
    expect(viewKey({ ...task, from: { workflow: ref('b', 'w'), nodeId: 'n' } })).toBe(viewKey(task))
    expect(viewKey(workflow)).toBe('workflow:b\0workflow\0w\0')
  })

  it('tells apart views of different artifacts, versions and kinds', () => {
    const keys = [
      viewKey({ screen: 'workflow', ref: ref('b', 'w') }),
      viewKey({ screen: 'workflow', ref: ref('b', 'x') }),
      viewKey({ screen: 'workflow', ref: { ...ref('b', 'w'), version: '2' } }),
      viewKey({ screen: 'task', bundle: 'b', templateId: 'w', kinds: [] }),
    ]
    expect(new Set(keys).size).toBe(4)
  })

  it('never gives two different views one key, whatever slashes the ids hold', () => {
    const a = viewKey({ screen: 'workflow', ref: ref('a/b', 'c') })
    const b = viewKey({ screen: 'workflow', ref: ref('a', 'b/c') })
    expect(a).not.toBe(b)
  })
})

describe('assertNever', () => {
  it('throws, naming the value, when a case slipped through', () => {
    expect(() => assertNever({ screen: 'unknown' } as never)).toThrow('unhandled screen: {"screen":"unknown"}')
  })
})

describe('breadcrumbTrail ids', () => {
  const wf = { bundle: 'b', kind: 'workflow' as const, id: 'same', version: '' }
  const titles = { workflow: () => null, node: () => null }
  const stack: StudioView[] = [
    { screen: 'workspace' },
    { screen: 'workflow', ref: wf },
    { screen: 'task', bundle: 'b', templateId: 'same', kinds: ['task_template'] },
    { screen: 'task', bundle: 'b', templateId: 't', kinds: ['task_template'], from: { workflow: wf, nodeId: 'n' } },
  ]

  it('gives a task opened with no node the id task:<templateId>, so it differs from a workflow with that id', () => {
    const trail = breadcrumbTrail(stack, titles)
    expect(trail.map((c) => c.label)).toContain('same')
    expect(trail[2]).toMatchObject({ label: 'same', id: 'task:same' })
    expect(trail[1].id).toBeUndefined()
  })

  it('leaves the id off a task opened from a node and off a trail built without titles', () => {
    expect(breadcrumbTrail(stack, titles)[3].id).toBeUndefined()
    for (const crumb of breadcrumbTrail(stack)) expect(Object.keys(crumb).sort()).toEqual(['depth', 'label'])
  })
})
