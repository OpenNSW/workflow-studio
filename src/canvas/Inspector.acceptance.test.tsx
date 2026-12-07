// Fixtures: test/fixtures/acceptance/workspace-npqs and workspace-tnsw-macros (see SOURCES.md in each), opened through
// the app over a memory store. Nodes are found by their accessible names; the inspector by its landmark.
import { describe, expect, it } from 'vitest'
import { waitFor, within } from '@testing-library/react'
import { buildReferenceIndex } from '@/domain/references'
import {
  breadcrumb,
  inspector,
  labelled,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
  workflowArtifact,
} from '@/test/acceptance/canvasApp'

/** The text that follows the first "Other fields" in the panel. */
function otherFields(panel: HTMLElement): string {
  const text = textOf(panel)
  const at = text.search(/other fields/i)
  expect(at, '"Other fields" in the inspector').toBeGreaterThanOrEqual(0)
  return text.slice(at)
}

describe('AT-3: node inspector shows the task link and raw mappings', () => {
  it('AT-3: review_application resolves its task template and lists its 4 input mapping rows as written', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(canvas, 'TASK review_application')

    await user.click(node(canvas, 'TASK review_application'))
    const panel = inspector()
    const input = await within(panel).findByRole('table', { name: /input mapping/i })

    const text = textOf(panel)
    expect(text).toMatch(labelled('task_template_id', 'npqs-visual-sample-draw--review'))
    expect(text).toMatch(/\btask_template\b/)
    expect(text).toContain('npqs/npqs_visual_sample_draw/task_template.json')
    expect(text).not.toMatch(/not found/i)

    const rows = within(input)
      .getAllByRole('row')
      .filter((r) => within(r).queryAllByRole('columnheader').length === 0)
    expect(rows).toHaveLength(4)
    const cells = rows.map((r) =>
      within(r)
        .getAllByRole('cell')
        .map((c) => c.querySelector('input')?.value ?? textOf(c)),
    )
    expect(cells).toEqual([
      ['callbackToken', 'callbackToken'],
      ['notification?', 'submission'],
      ['taskId', 'taskId'],
      ['consignmentId', 'consignmentId'],
    ])
    expect(within(panel).queryByRole('table', { name: /output mapping/i })).not.toBeInTheDocument()
  })
})

describe('AT-7: workflow summary and level', () => {
  it('AT-7: the macro workflow and the task-level review workflow show their summary and inferred level', async () => {
    const { store, workspace } = await loadFixture('workspace-npqs')
    const index = buildReferenceIndex(workspace)
    const macro = index.levelOf(workflowArtifact(workspace, 'npqs', 'npqs_visual_sample_draw').ref)
    const task = index.levelOf(workflowArtifact(workspace, 'npqs', 'npqs-visual-sample-draw--review-workflow').ref)
    expect(macro.reasons).toEqual(['its TASK nodes start task templates'])
    expect(task.level).toBe('task')

    const { user } = await renderOpenedApp(store, 'npqs')
    let canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(canvas, 'START start')
    let panel = inspector()
    let text = textOf(panel)
    expect(text).toContain('npqs_visual_sample_draw')
    expect(text).toContain('NPQS Draw Sample (Visual Inspection)')
    expect(text).toContain('npqs/npqs_visual_sample_draw/workflow.json')
    expect(text).toMatch(labelled('nodes', 3))
    expect(text).toMatch(labelled('edges', 2))
    expect(text).toMatch(labelled('level', 'macro'))
    expect(text).toContain('its TASK nodes start task templates')
    expect(text).toMatch(/\binferred\b|not pinned/i)

    await user.click(within(breadcrumb()).getByRole('button', { name: 'npqs' }))
    canvas = await openWorkflow(user, 'npqs-visual-sample-draw--review-workflow')
    await waitForNodes(canvas, 'START start')
    panel = inspector()
    await waitFor(() => expect(textOf(panel)).toContain('npqs/npqs_visual_sample_draw/review_workflow.json'))
    text = textOf(panel)
    expect(text).toMatch(labelled('level', 'task'))
    for (const reason of task.reasons) expect(text).toContain(reason)
    expect(text).toMatch(/task template\W+npqs-visual-sample-draw--review\W/)
    expect(text).not.toContain('its TASK nodes start task templates')
  })
})

describe('AT-8: fields core ignores are shown, not lost', () => {
  it('AT-8: lane and end under Other fields; split_task as fields', async () => {
    const { store } = await loadFixture('workspace-tnsw-macros')
    const { user } = await renderOpenedApp(store, 'tnsw')
    const canvas = await openWorkflow(user, 'trade-export')
    await waitForNodes(canvas, 'TASK trade_1_cha_selection')
    const panel = inspector()

    await user.click(node(canvas, 'TASK trade_1_cha_selection'))
    await waitFor(() => expect(textOf(panel)).toContain('Select Customs House Agent (CHA)'))
    expect(otherFields(panel)).toMatch(labelled('lane', '"Trader/CHA"'))

    await user.click(node(canvas, 'END end'))
    await waitFor(() => expect(textOf(panel)).not.toContain('Select Customs House Agent (CHA)'))
    expect(otherFields(panel)).toMatch(labelled('end', '{"outcome": "success"}'))
    expect(otherFields(panel)).not.toContain('Trader/CHA')

    await user.click(node(canvas, 'SPLIT_TASK trade_4_trigger_flows'))
    await waitFor(() => expect(textOf(panel)).toContain('Trigger Agency Flows'))
    const text = textOf(panel)
    expect(text).toContain('split_task')
    expect(text).toMatch(labelled('mode', 'DIFFERENT_TEMPLATES'))
    expect(text).toMatch(labelled('items_variable', 'trade.split_items'))
    expect(text).toMatch(labelled('results_variable', 'trade.agency_results'))
    expect(text).toMatch(labelled('failure_mode', 'COLLECT_ALL'))
    expect(text).not.toContain('"mode"')
  })
})
