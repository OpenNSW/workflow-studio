// Fixture: test/fixtures/acceptance/workspace-npqs/npqs/npqs_visual_sample_draw/render.json (see SOURCES.md there),
// read as text; the other cases are hand-made values.
import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@/domain/json/parse'
import { summarizeRenderConfig, type RenderSummary } from '@/domain/renderSummary'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'

const RENDER = 'npqs/npqs_visual_sample_draw/render.json'

function summaryOf(value: JsonValue): RenderSummary {
  const summary = summarizeRenderConfig(value)
  expect(summary, 'a render summary, not Raw').not.toHaveProperty('raw')
  return summary as RenderSummary
}

describe('AT-4 (unit): summarizeRenderConfig over the npqs render config', () => {
  it('AT-4 (unit): title, files, 3 sections in file order with their pointers and fields, and state PENDING_USER', () => {
    const value = JSON.parse(fixtureFiles('workspace-npqs')[RENDER]) as JsonValue
    const summary = summaryOf(value)
    expect(summary.title).toBe('NPQS Draw Sample (Visual Inspection)')
    expect(summary.type).toBe('APPLICATION')
    expect(summary.files).toEqual(['submission.attachments[*].attachment_file_url'])
    expect(summary.other.map(([k]) => k)).toEqual(['id'])

    expect(Array.isArray(summary.sections)).toBe(true)
    const sections = summary.sections as Exclude<RenderSummary['sections'], null | { raw: JsonValue }>
    expect(sections.map((s) => [s.key, s.pointer])).toEqual([
      ['submission_view', '/sections/submission_view'],
      ['review_form', '/sections/review_form'],
      ['status_message', '/sections/status_message'],
    ])
    const [submission, review, status] = sections
    expect(submission).toMatchObject({
      templateId: 'npqs-apply-phyto-cert--officer-view-form',
      projector: 'FORM',
      dataKey: 'submission',
      title: 'Submitted Application',
      visibleWhen: null,
      handles: null,
    })
    expect(review.handles).toEqual([
      { command: 'submit', label: 'Submit Review', element: 'primary_action', other: [] },
    ])
    expect(status.projector).toBe('MARKDOWN')
    expect(status.visibleWhen).toMatchObject({ states: ['QUEUED_EXTERNALLY'], other: [] })

    expect(Array.isArray(summary.states)).toBe(true)
    const states = summary.states as { name: string; actions: unknown }[]
    expect(states.map((s) => s.name)).toEqual(['PENDING_USER'])
    expect(states[0].actions).toEqual([{ command: 'submit', other: [] }])
  })
})

describe('Design: summarizeRenderConfig keeps what it doesn’t understand', () => {
  it('Design: a value that is not an object is Raw', () => {
    expect(summarizeRenderConfig([1, 2])).toEqual({ raw: [1, 2] })
    expect(summarizeRenderConfig('x')).toEqual({ raw: 'x' })
  })

  it('Design: non-object sections and states are Raw; raw handles and unknown members are kept as written', () => {
    expect(summaryOf({ sections: ['a'], states: 3 })).toMatchObject({ sections: { raw: ['a'] }, states: { raw: 3 } })

    const summary = summaryOf({
      layouts: { x: 1 },
      sections: { s: { projector: 'FORM', handles: 'all', extra: true }, t: { handles: [7, { command: 'c', z: 1 }] } },
    })
    expect(summary.other).toEqual([['layouts', { x: 1 }]])
    const [s, t] = summary.sections as { handles: unknown; other: [string, JsonValue][] }[]
    expect(s.handles).toEqual({ raw: 'all' })
    expect(s.other).toEqual([['extra', true]])
    expect(t.handles).toEqual([{ raw: 7 }, { command: 'c', other: [['z', 1]] }])
  })
})
