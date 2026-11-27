import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@/domain/json/parse'
import { summarizeRenderConfig, type RenderSummary } from '@/domain/renderSummary'

function summaryOf(value: JsonValue): RenderSummary {
  const summary = summarizeRenderConfig(value)
  if ('raw' in summary) throw new Error('expected a summary')
  return summary
}

describe('summarizeRenderConfig', () => {
  it('reads the title, type, files, sections and states, and keeps the rest', () => {
    const summary = summaryOf({
      id: 'x:render',
      title: 'T',
      type: 'APPLICATION',
      files: ['a.b'],
      layouts: { l: ['s'] },
      sections: {
        s: {
          templateId: 'form',
          projector: 'FORM',
          dataKey: 'k',
          title: 'S',
          visibleWhen: { states: ['A'], requireDataKey: 'd', requireClaim: 'role:x', more: 1 },
          handles: [{ command: 'go', label: 'Go', element: 'primary_action' }],
        },
      },
      states: { A: { actions: [{ command: 'go' }], order: { $ref: '#/layouts/l' } } },
    })
    expect(summary).toMatchObject({ title: 'T', type: 'APPLICATION', files: ['a.b'] })
    expect(summary.other).toEqual([
      ['id', 'x:render'],
      ['layouts', { l: ['s'] }],
    ])
    expect(summary.sections).toEqual([
      {
        key: 's',
        pointer: '/sections/s',
        templateId: 'form',
        projector: 'FORM',
        dataKey: 'k',
        title: 'S',
        visibleWhen: { states: ['A'], requireDataKey: 'd', requireClaim: 'role:x', other: [['more', 1]] },
        handles: [{ command: 'go', label: 'Go', element: 'primary_action', other: [] }],
        other: [],
      },
    ])
    expect(summary.states).toEqual([
      { name: 'A', actions: [{ command: 'go', other: [] }], order: { $ref: '#/layouts/l' }, other: [] },
    ])
  })

  it('has no sections or states when the config has none', () => {
    expect(summaryOf({})).toEqual({ sections: null, states: null, other: [] })
  })

  it('escapes a section key in its pointer', () => {
    const [section] = summaryOf({ sections: { 'a/b~c': {} } }).sections as { pointer: string }[]
    expect(section.pointer).toBe('/sections/a~1b~0c')
  })

  it('keeps a value that is not an object as Raw', () => {
    expect(summarizeRenderConfig(null)).toEqual({ raw: null })
    expect(summarizeRenderConfig([1])).toEqual({ raw: [1] })
  })

  it('keeps sections, states, visibleWhen, handles and actions of the wrong shape as Raw', () => {
    expect(summaryOf({ sections: 'x', states: [1] })).toMatchObject({ sections: { raw: 'x' }, states: { raw: [1] } })
    const summary = summaryOf({
      sections: { s: { visibleWhen: 'always', handles: { a: 1 } } },
      states: { A: { actions: 'all' } },
    })
    expect(summary.sections).toMatchObject([{ visibleWhen: { raw: 'always' }, handles: { raw: { a: 1 } } }])
    expect(summary.states).toMatchObject([{ actions: { raw: 'all' } }])
  })

  it('keeps a handle or action that is not an object as Raw', () => {
    const summary = summaryOf({ sections: { s: { handles: ['x'] } }, states: { A: { actions: [3] } } })
    expect(summary.sections).toMatchObject([{ handles: [{ raw: 'x' }] }])
    expect(summary.states).toMatchObject([{ actions: [{ raw: 3 }] }])
  })

  it('keeps a section or state that is not an object as written', () => {
    const summary = summaryOf({ sections: { s: 5 }, states: { A: 'x' } })
    expect(summary.sections).toMatchObject([{ key: 's', value: 5, handles: null, visibleWhen: null }])
    expect(summary.states).toMatchObject([{ name: 'A', value: 'x', actions: null }])
  })

  it('keeps sections in file order', () => {
    const keys = (summaryOf({ sections: { z: {}, a: {}, m: {} } }).sections as { key: string }[]).map((s) => s.key)
    expect(keys).toEqual(['z', 'a', 'm'])
  })
})
