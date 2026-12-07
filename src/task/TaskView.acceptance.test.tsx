// Fixtures: test/fixtures/acceptance/workspace-npqs and workspace-tnsw-npqs (see SOURCES.md in each), opened through the
// app over a memory store; only the StudioClient is faked. Some cases edit a file in the store first (noted per case).
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import { findArtifact } from '@/domain/workspace'
import { TaskView } from '@/task/TaskView'
import {
  drawnEdges,
  drawnNodes,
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
  SCREEN_CRASH,
  before,
  crumbButton,
  findTaskPanel,
  openReviewTask,
  openTaskButton,
  queryTaskPanel,
  trail,
  trailPattern,
  watchRenderErrors,
} from '@/test/acceptance/drilldownApp'

const MACRO_WF = 'npqs/npqs_visual_sample_draw/workflow.json'
const TEMPLATE = 'npqs/npqs_visual_sample_draw/task_template.json'
const REVIEW_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'
const RENDER = 'npqs/npqs_visual_sample_draw/render.json'
const MACRO_NAME = 'NPQS Draw Sample (Visual Inspection)'

/** The first `n` lines of a file: invalid JSON with a known line. */
const truncate = (text: string, n = 4): string => text.split('\n').slice(0, n).join('\n')

const canvasRegion = () => screen.queryByRole('region', { name: 'Workflow canvas' })

describe('AT-1: open a task from a macro TASK node', () => {
  it('AT-1: "Open task" shows the task template, its resolved links, the task-level canvas and the trail', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    const { panel, canvas } = await openReviewTask(user)

    const template = within(panel).getByRole('region', { name: 'Task template' })
    const text = textOf(template)
    expect(text).toContain('npqs-visual-sample-draw--review')
    expect(text).toMatch(labelled('type', 'APPLICATION'))
    expect(text).toMatch(labelled('claimable', 'yes'))
    expect(text).toMatch(labelled('roles', 'officer'))
    expect(text).toMatch(/\bworkflow_id\b[^]*\bnpqs-visual-sample-draw--review-workflow\b/)
    expect(text).toMatch(labelled('render_config_id', 'npqs-visual-sample-draw--review:render'))
    // Both links resolve to their files.
    expect(text).toMatch(
      /npqs-visual-sample-draw--review-workflow\b[^]*resolved[^]*npqs\/npqs_visual_sample_draw\/review_workflow\.json/,
    )
    expect(text).toMatch(
      /npqs-visual-sample-draw--review:render\b[^]*resolved[^]*npqs\/npqs_visual_sample_draw\/render\.json/,
    )
    expect(text).not.toMatch(/not found|failed to load/i)

    expect(drawnNodes(canvas).map((n) => n.getAttribute('aria-label'))).toEqual([
      'START start',
      'TASK userform',
      'TASK api_call',
      'END end',
    ])
    expect(
      drawnEdges(canvas)
        .map((e) => e.getAttribute('aria-label'))
        .sort(),
    ).toEqual(['edge e1', 'edge e2', 'edge e3'])

    expect(trail()).toMatch(
      trailPattern(['npqs', 'npqs_visual_sample_draw', 'review_application (npqs-visual-sample-draw--review)']),
    )
  })

  it('AT-1: double-clicking the macro TASK node opens the task in one step', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    const macro = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(macro, 'TASK review_application')

    await user.dblClick(node(macro, 'TASK review_application'))
    const panel = await findTaskPanel()
    expect(textOf(panel)).toContain('npqs-visual-sample-draw--review')
    const canvas = await findCanvas()
    await waitForNodes(canvas, 'TASK userform')
    expect(trail()).toMatch(
      trailPattern(['npqs', 'npqs_visual_sample_draw', 'review_application (npqs-visual-sample-draw--review)']),
    )
  })
})

describe('AT-4: render config summary', () => {
  it('AT-4: title, files, 3 sections in file order with their fields and links, then PENDING_USER with submit', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    const { panel } = await openReviewTask(user)

    const summary = within(panel).getByRole('region', { name: 'Render config' })
    const text = textOf(summary)
    expect(within(summary).getByRole('heading', { name: MACRO_NAME })).toBeInTheDocument()
    expect(text).toContain('submission.attachments[*].attachment_file_url')

    const keys = ['submission_view', 'review_form', 'status_message']
    const sections = keys.map((key) => within(summary).getByRole('listitem', { name: key }))
    expect(before(sections[0], sections[1])).toBe(true)
    expect(before(sections[1], sections[2])).toBe(true)

    const [submission, review, status] = sections.map((s) => textOf(s))
    expect(submission).toContain('FORM')
    expect(submission).toMatch(/\btemplateId\b[^]*\bnpqs-apply-phyto-cert--officer-view-form\b/)
    expect(submission).toMatch(/resolved[^]*npqs\/npqs_application_review\/userinput_jsonform\.json/)
    expect(submission).toMatch(labelled('dataKey', 'submission'))
    expect(submission).toMatch(/no handles/i)
    expect(submission).not.toMatch(/not found/i)

    expect(review).toContain('FORM')
    expect(review).toMatch(labelled('dataKey', 'reviewform'))
    expect(review).toMatch(/\bsubmit\b[^]*Submit Review[^]*primary_action/)
    expect(review).not.toMatch(/no handles/i)

    expect(status).toContain('MARKDOWN')
    expect(status).toMatch(/visible[^]*QUEUED_EXTERNALLY/i)

    // The states come after the sections.
    const afterSections = text.slice(text.indexOf(status) + status.length)
    expect(afterSections).toMatch(/PENDING_USER[^]*\bsubmit\b/)
  })
})

describe('AT-5: breadcrumbs lead back with the selection kept', () => {
  it('AT-5: the macro crumb shows the macro canvas with review_application selected; the npqs crumb the workspace', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    const { canvas } = await openReviewTask(user)
    await user.click(node(canvas, 'TASK api_call'))
    await waitFor(() => expect(textOf(inspector())).toContain('npqs-sample-draw--notify-decision'))

    await user.click(crumbButton('npqs_visual_sample_draw'))
    const macro = await findCanvas()
    await waitForNodes(macro, 'TASK review_application')
    expect(queryTaskPanel()).not.toBeInTheDocument()
    expect(drawnNodes(macro).map((n) => n.getAttribute('aria-label'))).toEqual([
      'START start',
      'TASK review_application',
      'END end',
    ])
    await waitFor(() => expect(textOf(inspector())).toContain('review_application'))
    const text = textOf(inspector())
    expect(text).toContain('npqs-visual-sample-draw--review')
    expect(text).not.toContain('npqs/npqs_visual_sample_draw/workflow.json')
    expect(text).not.toContain('npqs-sample-draw--notify-decision')
    expect(trail()).toMatch(trailPattern(['npqs', 'npqs_visual_sample_draw']))

    await user.click(crumbButton('npqs'))
    await waitFor(() => expect(workflowButton('npqs_visual_sample_draw')).toBeInTheDocument())
    expect(canvasRegion()).not.toBeInTheDocument()
    expect(queryTaskPanel()).not.toBeInTheDocument()
  })
})

describe('AT-6: keyboard only', () => {
  it('AT-6: Enter selects TASK review_application, a second Enter opens the task with focus on the task-level canvas', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    workflowButton('npqs_visual_sample_draw').focus()
    await user.keyboard('{Enter}')
    const macro = await findCanvas()
    await waitForNodes(macro, 'START start')
    ;(document.activeElement as HTMLElement | null)?.blur()

    for (let i = 0; i < 30 && !macro.contains(document.activeElement); i++) await user.tab()
    expect(document.activeElement).toBe(node(macro, 'START start'))
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(node(macro, 'TASK review_application'))

    // First Enter selects (#2's rule).
    await user.keyboard('{Enter}')
    await waitFor(() => expect(textOf(inspector())).toContain('npqs-visual-sample-draw--review'))
    expect(queryTaskPanel()).not.toBeInTheDocument()

    // Second Enter, on the selected node, opens the task.
    await user.keyboard('{Enter}')
    const panel = await findTaskPanel()
    expect(textOf(within(panel).getByRole('region', { name: 'Task template' }))).toContain(
      'npqs-visual-sample-draw--review',
    )
    const canvas = await findCanvas()
    await waitForNodes(canvas, 'TASK userform')
    expect(drawnNodes(canvas)).toHaveLength(4)
    expect(trail()).toMatch(
      trailPattern(['npqs', 'npqs_visual_sample_draw', 'review_application (npqs-visual-sample-draw--review)']),
    )
    // Focus is on the task-level canvas itself or on its first node.
    await waitFor(() => expect(canvas.contains(document.activeElement)).toBe(true))
    expect([canvas, node(canvas, 'START start')]).toContain(document.activeElement)
  })
})

describe('AT-N1: a dangling task template doesn’t break the view', () => {
  it('AT-N1: task_template_id missing-template opens a not-found task view with no canvas and working crumbs', async () => {
    const { store } = await loadFixture('workspace-npqs', (files) => {
      files[MACRO_WF] = files[MACRO_WF].replace(
        '"task_template_id": "npqs-visual-sample-draw--review"',
        '"task_template_id": "missing-template"',
      )
      expect(files[MACRO_WF]).toContain('missing-template')
    })
    const errors = watchRenderErrors()
    try {
      const { user } = await renderOpenedApp(store, 'npqs')
      const macro = await openWorkflow(user, 'npqs_visual_sample_draw')
      await waitForNodes(macro, 'TASK review_application')
      await user.click(node(macro, 'TASK review_application'))
      await user.click(openTaskButton())

      await waitFor(() =>
        expect(textOf(document.body)).toMatch(
          /not found\W+task template or step template\W+missing-template\W+in bundle\W+npqs\b/i,
        ),
      )
      expect(canvasRegion()).not.toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Task template' })).not.toBeInTheDocument()
      expect(trail()).toMatch(
        trailPattern(['npqs', 'npqs_visual_sample_draw', 'review_application (missing-template)']),
      )

      await user.click(crumbButton('npqs_visual_sample_draw'))
      const back = await findCanvas()
      await waitForNodes(back, 'TASK review_application')
      await waitFor(() => expect(textOf(inspector())).toContain('missing-template'))
      expect(textOf(inspector())).not.toContain(MACRO_NAME)

      await user.click(crumbButton('npqs'))
      await waitFor(() => expect(workflowButton('npqs_visual_sample_draw')).toBeInTheDocument())
      expect(textOf(document.body)).not.toMatch(SCREEN_CRASH)
      expect(errors.thrown()).toEqual([])
    } finally {
      errors.restore()
    }
  })
})

describe('AT-N2: dangling links inside a task are marked, the rest works', () => {
  it('AT-N2: from "Used by", render_config_id is not found and has no summary; workflow_id resolves to a 3-node canvas', async () => {
    const { store } = await loadFixture('workspace-tnsw-npqs')
    const { user } = await renderOpenedApp(store, 'tnsw')
    const canvas = await openWorkflow(user, 'npqs-visual-sample-draw-at-site')
    await waitForNodes(canvas, 'TASK officer_draw')
    await waitFor(() => expect(textOf(inspector())).toMatch(/used by/i))

    await user.click(openTaskButton())
    const panel = await findTaskPanel()
    const template = within(panel).getByRole('region', { name: 'Task template' })
    const text = textOf(template)
    expect(text).toMatch(/not found\W[^]*npqs-sample-draw-at-site:render/i)
    expect(text.match(/not found/gi)).toHaveLength(1)
    expect(text).toMatch(
      /npqs-visual-sample-draw-at-site\b[^]*resolved[^]*tnsw\/npqs\/4-0b-visual_sample_draw_at_site\/workflow\.json/,
    )
    expect(within(panel).queryByRole('region', { name: 'Render config' })).not.toBeInTheDocument()

    const taskCanvas = await findCanvas()
    await waitForNodes(taskCanvas, 'TASK officer_draw')
    expect(drawnNodes(taskCanvas)).toHaveLength(3)
    expect(trail()).toMatch(
      trailPattern(['tnsw', 'npqs-visual-sample-draw-at-site', 'task:npqs-visual-sample-draw-at-site']),
    )
  })
})

describe('AT-N4: navigation writes nothing', () => {
  it('AT-N4: following AT-7’s path and going back by every crumb never calls applyChange', async () => {
    const { store, files } = await loadFixture('workspace-tnsw-npqs')
    const applyChange = vi.spyOn(store, 'applyChange')
    const { user } = await renderOpenedApp(store, 'tnsw')

    const jump = async () => {
      const canvas = await openWorkflowOrCurrent(user)
      await user.click(node(canvas, 'TASK officer_draw'))
      await user.click(within(inspector()).getByRole('button', { name: /^Open the agency side/ }))
      const agency = await findCanvas()
      await waitForNodes(agency, 'TASK review_application')
    }

    await jump()
    await user.click(crumbButton('officer_draw'))
    await waitForNodes(await findCanvas(), 'TASK officer_draw')

    await jump()
    await user.click(crumbButton('npqs-visual-sample-draw-at-site'))
    await waitForNodes(await findCanvas(), 'TASK officer_draw')

    await user.click(crumbButton('tnsw'))
    await waitFor(() => expect(workflowButton('npqs-visual-sample-draw-at-site')).toBeInTheDocument())

    // Through "Used by" to the task view, then back by each of its crumbs.
    await waitForNodes(await openWorkflow(user, 'npqs-visual-sample-draw-at-site'), 'TASK officer_draw')
    await waitFor(() => expect(textOf(inspector())).toMatch(/used by/i))
    await user.click(openTaskButton())
    await findTaskPanel()
    await user.click(crumbButton('npqs-visual-sample-draw-at-site'))
    await waitForNodes(await findCanvas(), 'TASK officer_draw')
    await user.click(openTaskButton())
    await findTaskPanel()
    await user.click(crumbButton('tnsw'))
    await waitFor(() => expect(workflowButton('npqs-visual-sample-draw-at-site')).toBeInTheDocument())

    expect(applyChange).not.toHaveBeenCalled()
    expect(store.changes()).toEqual([])
    expect(store.files()).toEqual(files)
  }, 30_000)
})

/** The at-site canvas: the current one when it is shown, else opened from the bundle list. */
async function openWorkflowOrCurrent(user: Parameters<typeof openWorkflow>[0]): Promise<HTMLElement> {
  const current = canvasRegion()
  const canvas = current ?? (await openWorkflow(user, 'npqs-visual-sample-draw-at-site'))
  await waitForNodes(canvas, 'TASK officer_draw')
  return canvas
}

describe('Design failure modes: the task view', () => {
  it('Design: a task template that fails to load shows its load error, path and line, no panel and no canvas', async () => {
    const { store, workspace } = await loadFixture('workspace-npqs', (files) => {
      files[TEMPLATE] = truncate(files[TEMPLATE])
    })
    const broken = findArtifact(workspace, {
      bundle: 'npqs',
      kind: 'task_template',
      id: 'npqs-visual-sample-draw--review',
      version: '',
    })
    expect(broken?.loadError).toBeTruthy()
    const { message, line } = broken!.loadError!

    const { user } = await renderOpenedApp(store, 'npqs')
    const macro = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(macro, 'TASK review_application')
    await user.click(node(macro, 'TASK review_application'))
    await waitFor(() => expect(textOf(inspector())).toMatch(/failed to load/i))
    expect(textOf(inspector())).not.toMatch(/not found/i)

    await user.click(openTaskButton())
    await waitFor(() => expect(textOf(document.body)).toContain(message))
    const body = textOf(document.body)
    expect(body).toContain(TEMPLATE)
    expect(body).toMatch(new RegExp(`\\bline\\W*${line}\\b`, 'i'))
    expect(body).not.toMatch(/not found/i)
    expect(screen.queryByRole('region', { name: 'Task template' })).not.toBeInTheDocument()
    expect(canvasRegion()).not.toBeInTheDocument()
    expect(trail()).toMatch(
      trailPattern(['npqs', 'npqs_visual_sample_draw', 'review_application (npqs-visual-sample-draw--review)']),
    )
  })

  it('Design: a task-level workflow that fails to load marks workflow_id broken and shows #2’s load-error view', async () => {
    const { store, workspace } = await loadFixture('workspace-npqs', (files) => {
      files[REVIEW_WF] = truncate(files[REVIEW_WF], 10)
    })
    const broken = findArtifact(workspace, {
      bundle: 'npqs',
      kind: 'workflow',
      id: 'npqs-visual-sample-draw--review-workflow',
      version: '',
    })
    expect(broken?.loadError).toBeTruthy()

    const { user } = await renderOpenedApp(store, 'npqs')
    const macro = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(macro, 'TASK review_application')
    await user.click(node(macro, 'TASK review_application'))
    await user.click(openTaskButton())
    const panel = await findTaskPanel()

    const template = textOf(within(panel).getByRole('region', { name: 'Task template' }))
    expect(template).toMatch(/npqs-visual-sample-draw--review-workflow\b[^]*failed to load/i)
    expect(template).not.toMatch(/not found/i)
    // The render config still resolves.
    expect(within(panel).getByRole('region', { name: 'Render config' })).toBeInTheDocument()

    const alert = await screen.findByRole('alert')
    expect(textOf(alert)).toContain(broken!.loadError!.message)
    expect(textOf(document.body)).toContain(REVIEW_WF)
    expect(canvasRegion()).not.toBeInTheDocument()
  })

  it('Design: a render config that fails to load marks render_config_id broken and shows its error instead of the summary', async () => {
    const { store, workspace } = await loadFixture('workspace-npqs', (files) => {
      files[RENDER] = truncate(files[RENDER], 6)
    })
    const broken = findArtifact(workspace, {
      bundle: 'npqs',
      kind: 'generic_template',
      id: 'npqs-visual-sample-draw--review:render',
      version: '',
    })
    expect(broken?.loadError).toBeTruthy()

    const { user } = await renderOpenedApp(store, 'npqs')
    const { panel } = await openReviewTask(user)
    const template = textOf(within(panel).getByRole('region', { name: 'Task template' }))
    expect(template).toMatch(/npqs-visual-sample-draw--review:render\b[^]*failed to load/i)
    expect(template).not.toMatch(/not found/i)
    expect(within(panel).queryByRole('region', { name: 'Render config' })).not.toBeInTheDocument()
    const panelText = textOf(panel)
    expect(panelText).toContain(broken!.loadError!.message)
    expect(panelText).toContain(RENDER)
  })

  it('Design: a render_config_id that resolves to a form says it is not a render config and shows the JSON', async () => {
    const { store } = await loadFixture('workspace-npqs', (files) => {
      files[TEMPLATE] = files[TEMPLATE].replace(
        '"render_config_id": "npqs-visual-sample-draw--review:render"',
        '"render_config_id": "npqs-visual-sample-draw--officer-draw-form"',
      )
    })
    const { user } = await renderOpenedApp(store, 'npqs')
    const { panel } = await openReviewTask(user)
    await waitFor(() =>
      expect(textOf(panel)).toMatch(/npqs-visual-sample-draw--officer-draw-form\W+is not a render config/i),
    )
    expect(textOf(panel)).toContain('Record Sample Drawn At Site (Visual Inspection)')
    expect(textOf(panel)).not.toMatch(/no handles/i)
  })

  it('Design: TaskView for a template that is not in the workspace shows the not-found callout and no canvas', async () => {
    const { store, workspace } = await loadFixture('workspace-npqs')
    const onOpen = vi.fn()
    render(
      <Theme>
        <TaskView
          workspace={workspace}
          store={store}
          bundle="npqs"
          templateId="gone-template"
          kinds={['task_template']}
          selection={null}
          onSelectionChange={vi.fn()}
          onOpen={onOpen}
        />
      </Theme>,
    )
    await waitFor(() =>
      expect(textOf(document.body)).toMatch(/not found\W+task template\W+gone-template\W+in bundle\W+npqs\b/i),
    )
    expect(textOf(document.body)).not.toMatch(/step template/i)
    expect(canvasRegion()).not.toBeInTheDocument()
    expect(onOpen).not.toHaveBeenCalled()
  })
})
