// No fixture: the stacks below are the ones AT-1, AT-7 and AT-N2 build, written out by hand.
import { describe, expect, it } from 'vitest'
import { breadcrumbTrail, setSelection, viewFor, type StudioView } from '@/workspace/viewStack'

const ref = (bundle: string, id: string) => ({ bundle, kind: 'workflow', id, version: '' })
const WORKSPACE: StudioView = { screen: 'workspace' }
const MACRO = ref('npqs', 'npqs_visual_sample_draw')
const AT_SITE = ref('tnsw', 'npqs-visual-sample-draw-at-site')

describe('Design: viewFor and setSelection', () => {
  it('Design: viewFor keeps the origin, or none for a null origin', () => {
    const from = { workflow: MACRO, nodeId: 'review_application' }
    const target = {
      screen: 'task' as const,
      bundle: 'npqs',
      templateId: 'npqs-visual-sample-draw--review',
      kinds: ['task_template' as const],
    }
    expect(viewFor(target, from)).toEqual({ ...target, from })
    const direct = viewFor(target, null)
    expect(direct).toMatchObject(target)
    expect('from' in direct && direct.from !== undefined).toBe(false)
    expect(viewFor({ screen: 'workflow', ref: MACRO }, null)).toMatchObject({ screen: 'workflow', ref: MACRO })
  })

  it('Design: setSelection sets one entry’s selection and leaves the given stack as it was', () => {
    const stack: StudioView[] = [WORKSPACE, { screen: 'workflow', ref: MACRO }]
    const selection = { element: 'node' as const, index: 1, id: 'review_application' }
    const next = setSelection(stack, 1, selection)
    expect(next[1]).toEqual({ screen: 'workflow', ref: MACRO, selection })
    expect(next[0]).toEqual(WORKSPACE)
    expect(stack[1]).toEqual({ screen: 'workflow', ref: MACRO })
  })
})

describe('Design: breadcrumbTrail', () => {
  it('AT-1 (unit): npqs › npqs_visual_sample_draw › review_application (npqs-visual-sample-draw--review)', () => {
    const stack: StudioView[] = [
      WORKSPACE,
      { screen: 'workflow', ref: MACRO, selection: { element: 'node', index: 1, id: 'review_application' } },
      {
        screen: 'task',
        bundle: 'npqs',
        templateId: 'npqs-visual-sample-draw--review',
        kinds: ['task_template'],
        from: { workflow: MACRO, nodeId: 'review_application' },
      },
    ]
    expect(breadcrumbTrail(stack)).toEqual([
      { label: 'npqs', depth: 0 },
      { label: 'npqs_visual_sample_draw', depth: 1 },
      { label: 'review_application (npqs-visual-sample-draw--review)', depth: 2 },
    ])
  })

  it('AT-7 (unit): tnsw › at-site › officer_draw › npqs (a label) › npqs_visual_sample_draw', () => {
    const stack: StudioView[] = [
      WORKSPACE,
      { screen: 'workflow', ref: AT_SITE, selection: { element: 'node', index: 1, id: 'officer_draw' } },
      { screen: 'workflow', ref: MACRO, from: { workflow: AT_SITE, nodeId: 'officer_draw' } },
    ]
    expect(breadcrumbTrail(stack)).toEqual([
      { label: 'tnsw', depth: 0 },
      { label: 'npqs-visual-sample-draw-at-site', depth: 1 },
      { label: 'officer_draw', depth: 1 },
      { label: 'npqs', depth: null },
      { label: 'npqs_visual_sample_draw', depth: 2 },
    ])
  })

  it('AT-N2 (unit): a task opened from "Used by" is labelled by its template id', () => {
    const stack: StudioView[] = [
      WORKSPACE,
      { screen: 'workflow', ref: AT_SITE },
      {
        screen: 'task',
        bundle: 'tnsw',
        templateId: 'npqs-visual-sample-draw-at-site',
        kinds: ['task_template'],
      },
    ]
    expect(breadcrumbTrail(stack)).toEqual([
      { label: 'tnsw', depth: 0 },
      { label: 'npqs-visual-sample-draw-at-site', depth: 1 },
      { label: 'npqs-visual-sample-draw-at-site', depth: 2 },
    ])
  })
})
