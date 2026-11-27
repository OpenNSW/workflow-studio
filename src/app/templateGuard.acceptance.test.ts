// Acceptance tests for #6 (edit task templates and render configs), unit layer: #5's view key covers the template view,
// and a dirty template editor (registered without survivesPush) is discarded by a push on top or a back past it, and
// kept by a back to it.
// No fixture: the stacks are written out by hand in #3's StudioView shapes plus #6's template view.
import { describe, expect, it } from 'vitest'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { viewFor, type StudioView } from '@/workspace/viewStack'
import { discardedBy, viewKey, type GuardRegistration } from '@/app/unsavedGuard'

const ref = (kind: string, id: string): ArtifactRef => ({ bundle: 'npqs', kind, id, version: '' })
const WS: StudioView = { screen: 'workspace' }
const MACRO: StudioView = { screen: 'workflow', ref: ref('workflow', 'npqs_visual_sample_draw') }
const TASK: StudioView = {
  screen: 'task',
  bundle: 'npqs',
  templateId: 'npqs-visual-sample-draw--review',
  kinds: ['task_template'],
  from: { workflow: ref('workflow', 'npqs_visual_sample_draw'), nodeId: 'review_application' },
}
const TASK_TEMPLATE_REF = ref('task_template', 'npqs-visual-sample-draw--review')
const RENDER_REF = ref('generic_template', 'npqs-visual-sample-draw--review:render')
const EDIT_TASK: StudioView = { screen: 'template', ref: TASK_TEMPLATE_REF }
const EDIT_RENDER: StudioView = { screen: 'template', ref: RENDER_REF }

function draft(view: StudioView, depth: number): GuardRegistration {
  return {
    key: `${depth}:${viewKey(view)}`,
    dirty: true,
    message: 'Unsaved changes to task template npqs-visual-sample-draw--review',
    survivesPush: false,
    holders: [{ depth, viewKey: viewKey(view) }],
  }
}

describe('Decision: the template view in the view stack and the unsaved guard', () => {
  it('Decision: viewFor maps a template target; viewKey is stable per ref and distinct from other views', () => {
    expect(viewFor({ screen: 'template', ref: TASK_TEMPLATE_REF }, null)).toEqual(EDIT_TASK)
    expect(viewKey({ screen: 'template', ref: { ...TASK_TEMPLATE_REF } })).toBe(viewKey(EDIT_TASK))
    expect(viewKey(EDIT_TASK)).not.toBe(viewKey(EDIT_RENDER))
    expect(viewKey(EDIT_TASK)).not.toBe(viewKey(TASK))
    expect(viewKey(EDIT_TASK)).not.toBe(viewKey({ screen: 'workflow', ref: TASK_TEMPLATE_REF }))
  })

  it('Decision: a push on top of a dirty template view asks (the draft is discarded)', () => {
    const reg = draft(EDIT_TASK, 3)
    const from = [WS, MACRO, TASK, EDIT_TASK]
    const to = [
      ...from,
      { screen: 'workflow', ref: ref('workflow', 'npqs-visual-sample-draw--review-workflow') } as StudioView,
    ]
    expect(discardedBy([reg], from, to, false).map((r) => r.key)).toEqual([reg.key])
  })

  it('Decision: going back below the template view asks; going back to it from above keeps it', () => {
    const reg = draft(EDIT_TASK, 3)
    expect(discardedBy([reg], [WS, MACRO, TASK, EDIT_TASK], [WS, MACRO, TASK], false).map((r) => r.key)).toEqual([
      reg.key,
    ])
    const above = [WS, MACRO, TASK, EDIT_TASK, EDIT_RENDER]
    expect(discardedBy([reg], above, [WS, MACRO, TASK, EDIT_TASK], false)).toEqual([])
  })
})
