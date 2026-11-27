// Acceptance tests for #6 (edit task templates and render configs), unit layer: the preview's model, which mirrors core's
// zoneview renderer (visibility, layout keys first then the other visible keys sorted, legal handles).
// Fixtures: test/fixtures/acceptance/workspace-npqs/npqs/npqs_visual_sample_draw/render.json and
// workspace-npqs-apply/tnsw/npqs/1-apply/render.json (see SOURCES.md in each), read as text and edited in memory.
import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@/domain/json/parse'
import { summarizeRenderConfig, type RenderSummary } from '@/domain/renderSummary'
import { previewRenderState, type PreviewSection } from '@/domain/render/preview'
import { CORE_PROJECTORS, HANDLE_ELEMENTS, TASK_STATES } from '@/domain/render/vocabulary'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'

type Obj = { [k: string]: JsonValue }

const NPQS_RENDER = 'npqs/npqs_visual_sample_draw/render.json'
const APPLY_RENDER = 'tnsw/npqs/1-apply/render.json'

const npqs = () => JSON.parse(fixtureFiles('workspace-npqs')[NPQS_RENDER]) as Obj
const apply = () => JSON.parse(fixtureFiles('workspace-npqs-apply')[APPLY_RENDER]) as Obj

function summary(value: JsonValue): RenderSummary {
  const s = summarizeRenderConfig(value)
  expect(s).not.toHaveProperty('raw')
  return s as RenderSummary
}

function sectionsOf(value: JsonValue, state: string): PreviewSection[] {
  const p = previewRenderState(summary(value), state)
  if (!p.ok) throw new Error(`preview failed: ${p.message}`)
  return p.sections
}

const keys = (s: PreviewSection[]) => s.map((x) => x.key)

/** `value` with `layouts` and `states[state].order` set. */
function withLayout(value: Obj, layout: string[], state = 'PENDING_USER'): Obj {
  const states = value.states as Obj
  return {
    ...value,
    layouts: { main: layout },
    states: { ...states, [state]: { ...(states[state] as Obj), order: { $ref: '#/layouts/main' } } },
  }
}

describe('Decision: the preview follows core’s section order', () => {
  it('Decision: with no layout, visible keys are sorted, not in file order (AT-8’s model)', () => {
    const pending = sectionsOf(npqs(), 'PENDING_USER')
    expect(keys(pending)).toEqual(['review_form', 'submission_view'])
    expect(pending[0]).toMatchObject({ title: 'Officer Review', projector: 'FORM', dataKey: 'reviewform' })
    expect(pending[0].handles).toEqual([{ command: 'submit', label: 'Submit Review', element: 'primary_action' }])
    expect(pending[1].handles).toEqual([])

    const queued = sectionsOf(npqs(), 'QUEUED_EXTERNALLY')
    expect(keys(queued)).toEqual(['review_form', 'status_message', 'submission_view'])
    // QUEUED_EXTERNALLY has no actions, so no handle is legal.
    expect(queued.every((s) => s.handles.length === 0)).toBe(true)
  })

  it('Decision: the layout’s keys come first in its order, then the other visible keys sorted', () => {
    expect(keys(sectionsOf(withLayout(apply(), ['submission_form', 'assessment_outcome']), 'PENDING_USER'))).toEqual([
      'submission_form',
      'assessment_outcome',
    ])
    expect(keys(sectionsOf(withLayout(apply(), ['submission_form']), 'PENDING_USER'))).toEqual([
      'submission_form',
      'assessment_outcome',
    ])
    // Unknown and repeated layout keys are skipped; a hidden one isn't shown.
    expect(
      keys(
        sectionsOf(
          withLayout(apply(), ['nope', 'submission_form', 'submission_form', 'review_history']),
          'PENDING_USER',
        ),
      ),
    ).toEqual(['submission_form', 'assessment_outcome'])
  })

  it('Decision: a bad layout $ref makes the state fail to render, as core does', () => {
    const value = withLayout(apply(), ['submission_form'])
    const states = value.states as Obj
    const broken = {
      ...value,
      states: { ...states, PENDING_USER: { ...(states.PENDING_USER as Obj), order: { $ref: '#/layouts/missing' } } },
    }
    const p = previewRenderState(summary(broken), 'PENDING_USER')
    expect(p.ok).toBe(false)
  })
})

describe('Spec: visibility, data keys and drafts (AT-9’s model)', () => {
  it('Spec: PENDING_USER shows assessment_outcome needing reviewerform and submission_form with both handles', () => {
    const pending = sectionsOf(apply(), 'PENDING_USER')
    expect(keys(pending)).toEqual(['assessment_outcome', 'submission_form'])
    expect(pending[0].needsDataKey).toBe('reviewerform')
    expect(pending[1].needsDataKey).toBeNull()
    expect(pending[1].handles.map((h) => h.label)).toEqual(['Save as Draft', 'Submit Application'])
  })

  it('Design: states match visibleWhen case-insensitively, but actions only by the exact state key', () => {
    const lower = sectionsOf(apply(), 'pending_user')
    expect(keys(lower)).toEqual(['assessment_outcome', 'submission_form'])
    expect(lower[1].handles).toEqual([])
  })
})

describe('Spec: the vocabulary is data in one place', () => {
  it('Spec: core’s four projectors, the task states of §3.2 and the three handle elements', () => {
    expect([...CORE_PROJECTORS]).toEqual(['FORM', 'MARKDOWN', 'RAW', 'PAYMENT'])
    expect(TASK_STATES).toContain('PENDING_USER')
    expect(TASK_STATES).toContain('QUEUED_EXTERNALLY')
    expect([...HANDLE_ELEMENTS]).toEqual(['primary_action', 'secondary_action', 'draft_action'])
  })
})
