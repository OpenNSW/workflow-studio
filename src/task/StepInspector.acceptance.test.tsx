// Fixtures: test/fixtures/acceptance/workspace-npqs, workspace-tnsw-npqs and workspace-trade-split (see SOURCES.md in
// each), opened through the app over a memory store; only the StudioClient is faked. Some cases edit a file in the store
// first (noted per case).
import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { findArtifact } from '@/domain/workspace'
import {
  findCanvas,
  inspector,
  labelled,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
  workflowButton,
} from '@/test/acceptance/canvasApp'
import {
  before,
  crumbButton,
  findStepSection,
  openReviewTask,
  rowFor,
  trail,
  trailPattern,
} from '@/test/acceptance/drilldownApp'
import { builtinDescriptor, descriptorText, minimalDescriptor } from '@/test/acceptance/pluginFixtures'

const OFFICER_DRAW = 'tnsw/npqs/4-0b-visual_sample_draw_at_site/officer_draw.json'
const OFFICER_REVIEW = 'npqs/npqs_visual_sample_draw/officer_review.json'

/** #4 AT-7's workspace descriptor for HSCODE_SPLIT_BUILDER. */
const HSCODE_DESCRIPTOR = descriptorText(
  minimalDescriptor('HSCODE_SPLIT_BUILDER', {
    type: 'object',
    required: ['mappings'],
    properties: {
      mappings: {
        type: 'object',
        additionalProperties: { type: 'array', items: { type: 'string', 'x-ref': { kind: 'workflow' } } },
      },
    },
  }),
)

describe('AT-2: a form step is described by its plugin', () => {
  it('AT-2: TASK userform shows officer_review with USER_INPUT, its resolved form and both extensions', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    const { canvas } = await openReviewTask(user)

    await user.click(node(canvas, 'TASK userform'))
    const step = await findStepSection()
    const text = textOf(step)
    expect(text).toContain('npqs-visual-sample-draw--officer-review')
    expect(within(step).getByRole('button', { name: `Copy path ${OFFICER_REVIEW}` })).toHaveAttribute(
      'title',
      OFFICER_REVIEW,
    )
    expect(text).toMatch(labelled('task_type', 'USER_INPUT'))
    expect(text).toContain(String(builtinDescriptor('USER_INPUT').title))
    expect(text).toMatch(labelled('mode', 'suspends'))
    expect(text).toContain('PENDING_USER')
    expect(text).toMatch(labelled('output_namespace', 'reviewform'))
    expect(text).not.toMatch(/opaque plugin/i)

    const form = textOf(rowFor(step, 'user_jsonforms_id'))
    expect(form).toContain('npqs-visual-sample-draw--officer-draw-form')
    expect(form).toMatch(/resolved[^]*npqs\/npqs_visual_sample_draw\/officer_review_jsonform\.json/)
    expect(form).not.toMatch(/not found|failed to load/i)

    const authz = rowFor(step, 'authz')
    const payload = rowFor(step, 'payload_schema')
    expect(before(authz, payload)).toBe(true)
    expect(textOf(authz)).toMatch(labelled('phase', 'PRE_RESUME'))
    expect(textOf(authz)).toMatch(/"PENDING_USER"[^]*"submit"[^]*"officer"/)
    expect(textOf(payload)).toMatch(labelled('phase', 'PRE_RESUME'))
    expect(textOf(payload)).toMatch(/"form"[^]*"npqs-visual-sample-draw--officer-draw-form"/)
  })
})

describe('AT-3: a callback step is described by its plugin', () => {
  it('AT-3: TASK api_call shows AUTH_API_CALL, mode sync, notifyresult, and required service_id and path', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    const { canvas } = await openReviewTask(user)

    await user.click(node(canvas, 'TASK api_call'))
    const step = await findStepSection()
    const text = textOf(step)
    expect(text).toContain('npqs-sample-draw--notify-decision')
    expect(text).toMatch(labelled('task_type', 'AUTH_API_CALL'))
    expect(text).toMatch(labelled('mode', 'sync'))
    expect(text).toMatch(labelled('output_namespace', 'notifyresult'))

    const service = textOf(rowFor(step, 'service_id'))
    expect(service).toMatch(/^service_id\W+tnsw\b/)
    expect(service).toMatch(/\brequired\b/i)
    expect(service).not.toMatch(/\boptional\b/i)

    const path = textOf(rowFor(step, 'path'))
    expect(path).toContain('/api/v1/callbacks/{callbackToken}')
    expect(path).toMatch(/\brequired\b/i)
    expect(path).not.toMatch(/\boptional\b/i)
  })
})

describe('AT-7: open the agency side through an x-ref', () => {
  it('AT-7: officer_draw links service_workflow_id into bundle npqs; the jump opens it and the trail leads back', async () => {
    const { store } = await loadFixture('workspace-tnsw-npqs')
    const { user } = await renderOpenedApp(store, 'tnsw')
    const canvas = await openWorkflow(user, 'npqs-visual-sample-draw-at-site')
    await waitForNodes(canvas, 'TASK officer_draw')
    await waitFor(() =>
      expect(textOf(inspector())).toContain('tnsw/npqs/4-0b-visual_sample_draw_at_site/workflow.json'),
    )

    await user.click(node(canvas, 'TASK officer_draw'))
    const step = await findStepSection()
    expect(textOf(step)).toMatch(labelled('task_type', 'EXTERNAL_REVIEW'))
    expect(textOf(rowFor(step, 'service_id'))).toMatch(/^service_id\W+npqs\b/)
    const link = rowFor(step, 'service_workflow_id')
    const linkText = textOf(link)
    expect(linkText).toContain('npqs_visual_sample_draw')
    expect(linkText).toMatch(/resolved[^]*npqs\/npqs_visual_sample_draw\/workflow\.json/)
    expect(linkText).not.toMatch(/not found|failed to load/i)
    const jump = within(link).getByRole('button', { name: /^Open the agency side/ })
    expect(jump).toHaveAccessibleName(/workflow npqs_visual_sample_draw in bundle npqs/)

    await user.click(jump)
    const agency = await findCanvas()
    await waitForNodes(agency, 'TASK review_application')
    await waitFor(() => expect(textOf(inspector())).toContain('npqs/npqs_visual_sample_draw/workflow.json'))
    expect(trail()).toMatch(
      trailPattern(['tnsw', 'npqs-visual-sample-draw-at-site', 'officer_draw', 'npqs', 'npqs_visual_sample_draw']),
    )
    expect(trail()).toMatch(trailPattern(['officer_draw', 'npqs', 'npqs_visual_sample_draw'], { anchorStart: false }))
    // A bundle name later in the trail is a label, not a link.
    expect(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' })).queryByRole('button', { name: 'npqs' }),
    ).toBeNull()

    // officer_draw leads back to the at-site workflow with officer_draw selected.
    await user.click(crumbButton('officer_draw'))
    const back = await findCanvas()
    await waitForNodes(back, 'TASK officer_draw')
    expect(textOf(await findStepSection())).toMatch(labelled('task_type', 'EXTERNAL_REVIEW'))
    expect(trail()).toMatch(trailPattern(['tnsw', 'npqs-visual-sample-draw-at-site']))

    // So does the workflow crumb, after a second jump; and tnsw leads to the workspace screen.
    await user.click(
      within(rowFor(await findStepSection(), 'service_workflow_id')).getByRole('button', {
        name: /^Open the agency side/,
      }),
    )
    await waitForNodes(await findCanvas(), 'TASK review_application')
    await user.click(crumbButton('npqs-visual-sample-draw-at-site'))
    await waitForNodes(await findCanvas(), 'TASK officer_draw')
    expect(textOf(await findStepSection())).toContain('npqs-visual-sample-draw--officer-draw')
    await user.click(crumbButton('tnsw'))
    await waitFor(() => expect(workflowButton('npqs-visual-sample-draw-at-site')).toBeInTheDocument())
  }, 20_000)
})

describe('AT-9: an opaque plugin', () => {
  it('AT-9: HSCODE_SPLIT_BUILDER is opaque with its properties as JSON; with a workspace descriptor, mappings is a field', async () => {
    const { store } = await loadFixture('workspace-trade-split')
    const { user } = await renderOpenedApp(store, 'tnsw')
    let canvas = await openWorkflow(user, 'trade-prepare-split-items-flow')
    await waitForNodes(canvas, 'TASK build_split_items')
    await user.click(node(canvas, 'TASK build_split_items'))
    let step = await findStepSection()
    let text = textOf(step)
    expect(text).toMatch(labelled('task_type', 'HSCODE_SPLIT_BUILDER'))
    expect(text).toMatch(/opaque plugin\W+the target host must register\W+HSCODE_SPLIT_BUILDER/i)
    expect(text).toMatch(/"mappings"\s*:\s*\{\s*"0902\.30\.11"/)

    // Add the descriptor, reload descriptors from the workspace screen, and open the step again.
    store.setFile('plugins/HSCODE_SPLIT_BUILDER.json', HSCODE_DESCRIPTOR)
    await user.click(crumbButton('tnsw'))
    await user.click(await screen.findByRole('tab', { name: 'Plugins' }))
    await user.click(await screen.findByRole('button', { name: 'Reload plugins' }))
    await waitFor(() => expect(textOf(document.body)).toContain('HSCODE_SPLIT_BUILDER title'))
    await user.click(screen.getByRole('tab', { name: 'Artifacts' }))
    canvas = await openWorkflow(user, 'trade-prepare-split-items-flow')
    await waitForNodes(canvas, 'TASK build_split_items')
    await user.click(node(canvas, 'TASK build_split_items'))
    step = await findStepSection()
    text = textOf(step)
    expect(text).not.toMatch(/opaque plugin/i)
    expect(text).toContain('HSCODE_SPLIT_BUILDER title')
    const mappings = textOf(rowFor(step, 'mappings'))
    expect(mappings).toMatch(/\brequired\b/i)
    expect(mappings).toContain('0902.30.11')
  }, 20_000)
})

describe('AT-N3: an x-ref into a bundle that isn’t in the workspace', () => {
  it('AT-N3: with service_id fcau, service_workflow_id is not found naming bundle fcau, with no open action', async () => {
    const { store } = await loadFixture('workspace-tnsw-npqs', (files) => {
      files[OFFICER_DRAW] = files[OFFICER_DRAW].replace('"service_id": "npqs"', '"service_id": "fcau"')
      expect(files[OFFICER_DRAW]).toContain('"fcau"')
    })
    const { user } = await renderOpenedApp(store, 'tnsw')
    const canvas = await openWorkflow(user, 'npqs-visual-sample-draw-at-site')
    await waitForNodes(canvas, 'TASK officer_draw')
    await user.click(node(canvas, 'TASK officer_draw'))
    const step = await findStepSection()

    const link = textOf(rowFor(step, 'service_workflow_id'))
    expect(link).toMatch(/not found\W[^]*npqs_visual_sample_draw[^]*\bfcau\b[^]*not in the workspace/i)
    expect(link).not.toMatch(/\bresolved\b/i)
    expect(within(inspector()).queryByRole('button', { name: /open the agency side/i })).toBeNull()
    expect(within(inspector()).queryByRole('button', { name: /^open workflow/i })).toBeNull()
  })
})

describe('Design failure modes: the step inspector', () => {
  it('Design: a step template that fails to load shows its message, path and line, and nothing else', async () => {
    const { store, workspace } = await loadFixture('workspace-npqs', (files) => {
      files[OFFICER_REVIEW] = files[OFFICER_REVIEW].split('\n').slice(0, 5).join('\n')
    })
    const broken = findArtifact(workspace, {
      bundle: 'npqs',
      kind: 'subtask_template',
      id: 'npqs-visual-sample-draw--officer-review',
    })
    expect(broken?.loadError).toBeTruthy()
    const { message, line } = broken!.loadError!

    const { user } = await renderOpenedApp(store, 'npqs')
    const { canvas } = await openReviewTask(user)
    await user.click(node(canvas, 'TASK userform'))
    const step = await findStepSection()
    const text = textOf(step)
    expect(text).toContain(message)
    expect(text).toContain(OFFICER_REVIEW)
    expect(text).toMatch(new RegExp(`\\bline\\W*${line}\\b`, 'i'))
    expect(text).not.toMatch(/not found|opaque plugin|output_namespace|task_type/i)
  })
})
