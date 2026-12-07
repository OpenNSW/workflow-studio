import { describe, expect, it } from 'vitest'
import { linkState, referenceAt } from '@/domain/drilldown'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { loadFixture } from '@/test/acceptance/canvasApp'

const TEMPLATE = { bundle: 'npqs', kind: 'task_template', id: 'npqs-visual-sample-draw--review', version: '' } as const
const WORKFLOW = { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw', version: '' } as const

function stateAt(ws: Workspace, from: typeof TEMPLATE | typeof WORKFLOW, pointer: string) {
  const owner = findArtifact(ws, from)
  if (owner === undefined) throw new Error('missing artifact')
  const reference = referenceAt(buildReferenceIndex(ws), owner.ref, pointer)
  if (reference === undefined) throw new Error(`no reference at ${pointer}`)
  return linkState(ws, reference)
}

describe('what a reference id opens', () => {
  it('a task template id opens the task template editor', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const state = stateAt(workspace, WORKFLOW, '/nodes/1/task_template_id')
    expect(state).toMatchObject({ state: 'resolved', idOpen: { screen: 'template', ref: TEMPLATE } })
  })

  it('a workflow id opens the workflow', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const state = stateAt(workspace, TEMPLATE, '/workflow_id')
    expect(state).toMatchObject({ state: 'resolved', idOpen: { screen: 'workflow' } })
  })

  it('a render config id opens the render config editor', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const state = stateAt(workspace, TEMPLATE, '/render_config_id')
    expect(state).toMatchObject({
      state: 'resolved',
      idOpen: { screen: 'template', ref: { kind: 'generic_template' } },
    })
  })

  it('a step template id opens the step template editor', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const review = findArtifact(workspace, WORKFLOW)
    if (review?.model?.kind !== 'workflow') throw new Error('not a workflow')
    const reference = buildReferenceIndex(workspace)
      .outgoing(findArtifact(workspace, { ...TEMPLATE, id: 'npqs-visual-sample-draw--review' })!.ref)
      .at(0)
    expect(reference).toBeDefined()
    const stepRef = {
      bundle: 'npqs',
      kind: 'subtask_template',
      id: 'npqs-visual-sample-draw--officer-review',
      version: '',
    } as const
    const step = findArtifact(workspace, stepRef)
    expect(step).toBeDefined()
    const taskWorkflow = findArtifact(workspace, {
      bundle: 'npqs',
      kind: 'workflow',
      id: 'npqs-visual-sample-draw--review-workflow',
      version: '',
    })
    const link = buildReferenceIndex(workspace)
      .outgoing(taskWorkflow!.ref)
      .find((r) => r.targetKinds.includes('subtask_template'))
    expect(link).toBeDefined()
    expect(linkState(workspace, link!)).toMatchObject({ state: 'resolved', idOpen: { screen: 'template' } })
  })

  it('a link to nothing, or to a file that failed to load, has no target', async () => {
    const { workspace } = await loadFixture('workspace-npqs', (files) => {
      const path = 'npqs/npqs_visual_sample_draw/render.json'
      files[path] = files[path].split('\n').slice(0, 6).join('\n')
    })
    const broken = stateAt(workspace, TEMPLATE, '/render_config_id')
    expect(broken.state).toBe('broken')
    expect(broken).not.toHaveProperty('idOpen')
    const owner = findArtifact(workspace, TEMPLATE)!
    const missing = linkState(workspace, {
      from: owner.ref,
      pointer: '/workflow_id',
      pointers: ['/workflow_id'],
      targetId: 'nope',
      targetKinds: ['workflow'],
      targetBundle: 'npqs',
      target: null,
    })
    expect(missing.state).toBe('missing')
    expect(missing).not.toHaveProperty('idOpen')
  })
})

describe('what a form id opens', () => {
  it('a render config section’s form id opens the form screen', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const render = findArtifact(workspace, {
      bundle: 'npqs',
      kind: 'generic_template',
      id: 'npqs-visual-sample-draw--review:render',
      version: '',
    })!
    const reference = buildReferenceIndex(workspace)
      .outgoing(render.ref)
      .find((r) => r.targetId === 'npqs-visual-sample-draw--officer-draw-form')
    expect(reference).toBeDefined()
    expect(linkState(workspace, reference!)).toMatchObject({
      state: 'resolved',
      open: null,
      idOpen: {
        screen: 'template',
        ref: { kind: 'generic_template', id: 'npqs-visual-sample-draw--officer-draw-form' },
      },
    })
  })
})
