// Acceptance tests for #5 (edit workflows), unit layer: which dirty registrations a view-stack change discards.
// No fixture: the stacks are written out by hand in #3's StudioView shapes.
import { describe, expect, it } from 'vitest'
import type { ArtifactRef } from '@/domain/artifacts/types'
import type { StudioView } from '@/workspace/viewStack'
import { discardedBy, viewKey, type GuardRegistration } from '@/app/unsavedGuard'

const ref = (id: string): ArtifactRef => ({ bundle: 'npqs', kind: 'workflow', id, version: '' })
const WS: StudioView = { screen: 'workspace' }
const MACRO: StudioView = { screen: 'workflow', ref: ref('npqs_visual_sample_draw') }
const REVIEW: StudioView = { screen: 'workflow', ref: ref('npqs-visual-sample-draw--review-workflow') }
const TASK: StudioView = {
  screen: 'task',
  bundle: 'npqs',
  templateId: 'npqs-visual-sample-draw--review',
  kinds: ['task_template'],
  from: { workflow: ref('npqs_visual_sample_draw'), nodeId: 'review_application' },
}

function reg(
  key: string,
  holders: [number, StudioView][],
  { dirty = true, survivesPush = true }: { dirty?: boolean; survivesPush?: boolean } = {},
): GuardRegistration {
  return {
    key,
    dirty,
    message: `Unsaved changes to ${key}`,
    survivesPush,
    holders: holders.map(([depth, v]) => ({ depth, viewKey: viewKey(v) })),
  }
}

const keys = (rs: GuardRegistration[]) => rs.map((r) => r.key)

describe('AT-D8: discardedBy over stable view keys', () => {
  it('AT-D8: viewKey ignores the selection and origin', () => {
    expect(viewKey({ ...MACRO, selection: { element: 'node', index: 1, id: 'review_application' } })).toBe(
      viewKey(MACRO),
    )
    expect(viewKey({ ...TASK, from: undefined, selection: null })).toBe(viewKey(TASK))
    expect(viewKey(MACRO)).not.toBe(viewKey(REVIEW))
    expect(viewKey(TASK)).not.toBe(viewKey(MACRO))
  })

  it('AT-D8: a push keeps a survivesPush registration and discards one without it held by the old top', () => {
    const editor = reg('npqs/npqs_visual_sample_draw/workflow.json', [[1, MACRO]])
    const draft = reg('1:template', [[1, MACRO]], { survivesPush: false })
    expect(keys(discardedBy([editor, draft], [WS, MACRO], [WS, MACRO, TASK], false))).toEqual(['1:template'])
  })

  it('AT-D8: a push that rewrites a lower entry’s selection discards nothing', () => {
    const editor = reg('npqs/npqs_visual_sample_draw/workflow.json', [[1, MACRO]])
    const selected: StudioView = { ...MACRO, selection: { element: 'node', index: 1, id: 'review_application' } }
    expect(discardedBy([editor], [WS, MACRO], [WS, selected, TASK], false)).toEqual([])
  })

  it('AT-D8: backTo past the entry, or a change of opened workspace, discards it', () => {
    const editor = reg('npqs/npqs_visual_sample_draw/workflow.json', [[1, MACRO]])
    expect(keys(discardedBy([editor], [WS, MACRO, TASK], [WS], false))).toEqual([editor.key])
    expect(keys(discardedBy([editor], [WS, MACRO], [WS, MACRO], true))).toEqual([editor.key])
    // Going back to the entry itself keeps it.
    expect(discardedBy([editor], [WS, MACRO, TASK], [WS, MACRO], false)).toEqual([])
  })

  it('AT-D8: a session held at two depths survives while either holder remains', () => {
    const path = 'npqs/npqs_visual_sample_draw/review_workflow.json'
    const shared = reg(path, [
      [1, REVIEW],
      [2, TASK],
    ])
    expect(discardedBy([shared], [WS, REVIEW, TASK], [WS, REVIEW], false)).toEqual([])
    expect(discardedBy([shared], [WS, REVIEW, TASK], [WS, MACRO, TASK], false)).toEqual([])
    expect(keys(discardedBy([shared], [WS, REVIEW, TASK], [WS, MACRO], false))).toEqual([path])
    expect(keys(discardedBy([shared], [WS, REVIEW, TASK], [WS], false))).toEqual([path])
  })

  it('AT-D8: a clean registration is never discarded', () => {
    const clean = reg('npqs/npqs_visual_sample_draw/workflow.json', [[1, MACRO]], { dirty: false })
    expect(discardedBy([clean], [WS, MACRO], [WS], false)).toEqual([])
    expect(discardedBy([clean], [WS, MACRO], [WS, MACRO], true)).toEqual([])
  })
})
