// Fixture: test/fixtures/acceptance/workspace-tnsw-npqs (see SOURCES.md there), opened through the app over a memory
// store; only the StudioClient is faked.
import { describe, expect, it } from 'vitest'
import { waitFor, within } from '@testing-library/react'
import { findArtifact } from '@/domain/workspace'
import {
  inspector,
  labelled,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
} from '@/test/acceptance/canvasApp'
import { findStepSection } from '@/test/acceptance/drilldownApp'

const AT_SITE_TEMPLATE = 'tnsw/npqs/4-0b-visual_sample_draw_at_site/task_template.json'

/** The inspector's text from "Used by" on. */
function usedBy(panel: HTMLElement): string {
  const text = textOf(panel)
  const at = text.search(/used by/i)
  expect(at, '"Used by" in the inspector').toBeGreaterThanOrEqual(0)
  return text.slice(at)
}

describe('AT-8: a task-level workflow opened directly shows who uses it', () => {
  it('AT-8: npqs-visual-sample-draw-at-site lists its task template under "Used by" and level task', async () => {
    const { store } = await loadFixture('workspace-tnsw-npqs')
    const { user } = await renderOpenedApp(store, 'tnsw')
    const canvas = await openWorkflow(user, 'npqs-visual-sample-draw-at-site')
    await waitForNodes(canvas, 'TASK officer_draw')
    const panel = inspector()
    await waitFor(() => expect(textOf(panel)).toMatch(/used by/i))

    const rows = usedBy(panel)
    expect(rows).toMatch(
      /npqs-visual-sample-draw-at-site\b[^]*tnsw\/npqs\/4-0b-visual_sample_draw_at_site\/task_template\.json/,
    )
    expect(textOf(panel)).toMatch(labelled('level', 'task'))
    expect(within(panel).getAllByRole('button', { name: /^Open task\b/ })).toHaveLength(1)
  })
})

describe('Decision: a task template that fails to load is missing from "Used by"', () => {
  it('Decision: with the at-site task template broken, the workflow view lists no task template and still works', async () => {
    const { store, workspace } = await loadFixture('workspace-tnsw-npqs', (files) => {
      files[AT_SITE_TEMPLATE] = files[AT_SITE_TEMPLATE].split('\n').slice(0, 3).join('\n')
    })
    expect(
      findArtifact(workspace, { bundle: 'tnsw', kind: 'task_template', id: 'npqs-visual-sample-draw-at-site' })
        ?.loadError,
    ).toBeTruthy()
    const { user } = await renderOpenedApp(store, 'tnsw')
    const canvas = await openWorkflow(user, 'npqs-visual-sample-draw-at-site')
    await waitForNodes(canvas, 'TASK officer_draw')
    const panel = inspector()
    await waitFor(() => expect(textOf(panel)).toContain('tnsw/npqs/4-0b-visual_sample_draw_at_site/workflow.json'))
    expect(textOf(panel)).not.toContain(AT_SITE_TEMPLATE)
    expect(within(panel).queryByRole('button', { name: /^Open task\b/ })).toBeNull()
    // With no loaded task template naming it, the host level rule reads it as macro (#7; approved re-stub, 2026-11-30).
    // Its TASK node's step template still opens.
    expect(textOf(panel)).toMatch(labelled('level', 'macro'))
    await user.click(node(canvas, 'TASK officer_draw'))
    expect(textOf(await findStepSection())).toMatch(labelled('task_type', 'EXTERNAL_REVIEW'))
  })
})
