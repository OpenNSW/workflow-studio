// Acceptance tests for #21b, unit layer: a step node's jump to the workflow its step links to (F11), through `stepJump`.
// Fixtures: test/fixtures/acceptance/workspace-tnsw-npqs and workspace-npqs (see SOURCES.md in each).
import { describe, expect, it } from 'vitest'
import { stepJump } from '@/domain/drilldown'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact } from '@/domain/workspace'
import { loadFixture } from '@/test/acceptance/canvasApp'

describe('F11 (unit): stepJump', () => {
  it('F11: officer_draw’s step links npqs_visual_sample_draw in bundle npqs, a cross-bundle workflow jump', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-npqs')
    const index = buildReferenceIndex(workspace)
    const step = findArtifact(workspace, {
      bundle: 'tnsw',
      kind: 'subtask_template',
      id: 'npqs-visual-sample-draw--officer-draw',
      version: '',
    })
    expect(step).toBeDefined()
    const jump = stepJump(workspace, index, step!)
    expect(jump).toEqual({
      open: {
        screen: 'workflow',
        ref: { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw', version: '' },
      },
      targetId: 'npqs_visual_sample_draw',
      crossBundle: true,
    })
  })

  it('F11: a step that links no workflow (officer_review, a USER_INPUT form step) has no jump', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const index = buildReferenceIndex(workspace)
    const step = findArtifact(workspace, {
      bundle: 'npqs',
      kind: 'subtask_template',
      id: 'npqs-visual-sample-draw--officer-review',
      version: '',
    })
    expect(step).toBeDefined()
    expect(stepJump(workspace, index, step!)).toBeNull()
  })

  it('F11: a link whose workflow isn’t in the workspace has no jump', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-npqs', (files) => {
      const manifest = JSON.parse(files['npqs/manifest.json']) as { artifacts: { kind: string; id: string }[] }
      manifest.artifacts = manifest.artifacts.filter(
        (a) => !(a.kind === 'workflow' && a.id === 'npqs_visual_sample_draw'),
      )
      files['npqs/manifest.json'] = JSON.stringify(manifest, null, 2)
    })
    const index = buildReferenceIndex(workspace)
    const step = findArtifact(workspace, {
      bundle: 'tnsw',
      kind: 'subtask_template',
      id: 'npqs-visual-sample-draw--officer-draw',
      version: '',
    })
    expect(stepJump(workspace, index, step!)).toBeNull()
  })
})
