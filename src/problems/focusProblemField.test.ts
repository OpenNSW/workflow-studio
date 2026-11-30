import { afterEach, describe, expect, it } from 'vitest'
import type { Problem } from '@/domain/validation/problem'
import { focusProblemField, problemTarget } from '@/problems/focusProblemField'

const problem = (path: string, pointer: string): Problem => ({
  severity: 'error',
  code: 'no_start',
  message: 'm',
  artifact: { bundle: 'b', kind: 'workflow', id: 'w', version: '' },
  path,
  pointer,
  source: { repo: 'core', file: 'f', symbol: 's' },
})

function mount(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.append(root)
  return root
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('problemTarget', () => {
  it('joins the path and the pointer', () => {
    expect(problemTarget('b/w.json', '/nodes/1/id')).toEqual({ 'data-problem-target': 'b/w.json#/nodes/1/id' })
  })
})

describe('focusProblemField', () => {
  it('focuses the field marked with the problem’s path and pointer', () => {
    const root = mount(
      `<input id="a" data-problem-target="b/w.json#/nodes/1/id"><input id="b" data-problem-target="b/w.json#/nodes/2/id">`,
    )
    expect(focusProblemField(root, problem('b/w.json', '/nodes/2/id'))).toBe(true)
    expect(document.activeElement?.id).toBe('b')
  })

  it('prefers the longest pointer that is the problem’s pointer or an ancestor of it, and not a mere prefix of a name', () => {
    const root = mount(
      `<input id="short" data-problem-target="b/w.json#/nodes/1"><input id="long" data-problem-target="b/w.json#/nodes/1/split_task"><input id="other" data-problem-target="b/w.json#/nodes/10">`,
    )
    focusProblemField(root, problem('b/w.json', '/nodes/1/split_task/items_variable'))
    expect(document.activeElement?.id).toBe('long')
    focusProblemField(root, problem('b/w.json', '/nodes/1/timer'))
    expect(document.activeElement?.id).toBe('short')
  })

  it('ignores a field marked with another file', () => {
    const root = mount(`<input id="a" data-problem-target="b/other.json#/id">`)
    expect(focusProblemField(root, problem('b/w.json', '/id'))).toBe(false)
  })

  it('falls back to a field that knows only its pointer, and focuses the input inside a wrapper', () => {
    const root = mount(`<div data-pointer="/workflow_id"><input id="inner"></div>`)
    expect(focusProblemField(root, problem('b/t.json', '/workflow_id'))).toBe(true)
    expect(document.activeElement?.id).toBe('inner')
  })

  it('sends a member no field shows to the editor’s JSON field for other members', () => {
    const root = mount(
      `<textarea id="other" data-pointer="/other"></textarea><textarea id="props" data-pointer="/plugin_properties/other"></textarea>`,
    )
    focusProblemField(root, problem('b/t.json', '/x_future'))
    expect(document.activeElement?.id).toBe('other')
    focusProblemField(root, problem('b/t.json', '/plugin_properties/extra'))
    expect(document.activeElement?.id).toBe('props')
  })

  it('finds nothing when no field matches', () => {
    expect(focusProblemField(mount('<input>'), problem('b/w.json', '/id'))).toBe(false)
  })
})
