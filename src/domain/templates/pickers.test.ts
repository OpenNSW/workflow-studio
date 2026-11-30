import { describe, expect, it } from 'vitest'
import { artifactChoices, xRefChoices } from '@/domain/templates/pickers'
import { loadFixture } from '@/test/acceptance/canvasApp'

describe('artifactChoices', () => {
  it('lists one choice per id in manifest order, flagging a file that failed to load', async () => {
    const { workspace } = await loadFixture('workspace-npqs', (files) => {
      files['npqs/npqs_visual_sample_draw/review_workflow.json'] = '{'
    })
    const choices = artifactChoices(workspace, 'npqs', 'workflow')
    expect(choices.map((c) => c.id)).toEqual(['npqs_visual_sample_draw', 'npqs-visual-sample-draw--review-workflow'])
    expect(choices.map((c) => c.loads)).toEqual([true, false])
  })

  it('keeps only loaded generic templates of the shapes asked for', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    expect(artifactChoices(workspace, 'npqs', 'generic_template', ['render_config']).map((c) => c.id)).toEqual([
      'npqs-visual-sample-draw--review:render',
    ])
    expect(artifactChoices(workspace, 'npqs', 'generic_template', ['form', 'markdown']).length).toBeGreaterThan(0)
  })

  it('is empty for an unknown bundle', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    expect(artifactChoices(workspace, 'nope', 'workflow')).toEqual([])
  })
})

describe('xRefChoices', () => {
  it('uses the step bundle, a literal bundle, or the bundle a sibling field names', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const ids = (xRef: Parameters<typeof xRefChoices>[2], siblings: Parameters<typeof xRefChoices>[3] = {}) =>
      xRefChoices(workspace, 'npqs', xRef, siblings).map((c) => c.id)
    expect(ids({ kind: 'workflow', bundle: null })).toHaveLength(2)
    expect(ids({ kind: 'workflow', bundle: { literal: 'nope' } })).toEqual([])
    expect(ids({ kind: 'workflow', bundle: { field: 'bundle' } }, { bundle: 'npqs' })).toHaveLength(2)
    expect(ids({ kind: 'workflow', bundle: { field: 'bundle' } }, {})).toEqual([])
    expect(ids({ kind: 'workflow', bundle: { field: 'bundle' } }, [])).toEqual([])
  })
})
