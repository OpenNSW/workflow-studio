// Acceptance tests for #21a, ui layer: one right panel with tabs (AT-3), the panel shell that owns the Task tab in every
// load state, and the panel's width rules.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), opened through the app over a memory store;
// only the StudioClient is faked. jsdom lays nothing out, so sizeLayout gives the page's containers a 1024×768 size.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { createMemoryStore } from '@/domain/memoryStore'
import { layoutPathFor } from '@/shared/paths'
import {
  PANEL_DEFAULT_WIDTH,
  PANEL_MAX_SHARE,
  PANEL_MIN_WIDTH,
  SidePanel,
  panelWidth,
  type PanelTab,
} from '@/ui/SidePanel'
import {
  findCanvas,
  inspector,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
  workflowButton,
} from '@/test/acceptance/canvasApp'
import { findTaskPanel, openReviewTask, openTaskButton, queryTaskPanel } from '@/test/acceptance/drilldownApp'
import { spyStore } from '@/test/acceptance/spyStore'
import { isEditing, turnOnEdit } from '@/test/acceptance/editMode'
import {
  choosePanelTab,
  findPanelTab,
  isSelectedTab,
  panelTab,
  panelWidthNow,
  queryPanelTab,
  resizeHandle,
  sizeLayout,
} from '@/test/acceptance/panelApp'

const UI = 30_000
const REVIEW_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'
const TEMPLATE = 'npqs/npqs_visual_sample_draw/task_template.json'

let restoreLayout: () => void = () => {}
beforeEach(() => {
  restoreLayout = sizeLayout(1024, 768)
})
afterEach(() => {
  restoreLayout()
})

const truncate = (text: string, lines: number): string => text.split('\n').slice(0, lines).join('\n')

/** Opens review_application's task from the macro, without waiting for the task's canvas. */
async function openTask(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  const macro = await openWorkflow(user, 'npqs_visual_sample_draw')
  await waitForNodes(macro, 'TASK review_application')
  await user.click(node(macro, 'TASK review_application'))
  await user.click(openTaskButton())
}

describe('AT-3: one panel at 1024×768', () => {
  it(
    'AT-3: the task view of review_application has one right panel with tabs; the canvas keeps at least 55% of the width',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await openReviewTask(user)
      const tabNames = () =>
        within(screen.getByRole('tablist'))
          .getAllByRole('tab')
          .map((t) => t.textContent?.trim())

      // View mode (the default) has no Add tab; Edit adds it to the same single panel.
      expect(isEditing()).toBe(false)
      expect(screen.getAllByRole('tablist')).toHaveLength(1)
      expect(tabNames()).toEqual(['Task', 'Selection'])
      turnOnEdit()
      await waitFor(() => expect(tabNames()).toEqual(['Task', 'Selection', 'Add']))
      const panel = await findTaskPanel()
      const canvas = await findCanvas()

      expect(screen.getAllByRole('tablist')).toHaveLength(1)
      expect(screen.getAllByRole('separator', { name: 'Resize panel' })).toHaveLength(1)
      expect(isSelectedTab(panelTab('Task'))).toBe(true)

      // The Task panel is the Task tab's content, not a column of its own; one tab's content shows at a time.
      const tabpanel = screen.getByRole('tabpanel')
      expect(tabpanel).toContainElement(panel)
      expect(screen.queryByRole('complementary', { name: 'Inspector' })).toBeNull()
      expect(screen.queryByRole('region', { name: 'Palette' })).toBeNull()
      expect(screen.getAllByRole('complementary')).toEqual([panel])
      expect(tabpanel).not.toContainElement(canvas)

      const width = panelWidthNow()
      expect(width).toBe(PANEL_DEFAULT_WIDTH)
      expect(width).toBeLessThanOrEqual(Math.floor(1024 * PANEL_MAX_SHARE))
      expect((1024 - width) / 1024).toBeGreaterThanOrEqual(0.55)

      // Selecting a node moves to the Selection tab; the Task tab is still there.
      await user.click(node(canvas, 'TASK userform'))
      await waitFor(() => expect(isSelectedTab(panelTab('Selection'))).toBe(true))
      expect(within(screen.getByRole('tabpanel')).getByRole('complementary', { name: 'Inspector' })).toBe(inspector())
      expect(queryTaskPanel()).toBeNull()
      choosePanelTab('Task')
      expect(await findTaskPanel()).toBeInTheDocument()
      expect(screen.getAllByRole('tablist')).toHaveLength(1)
    },
    UI,
  )

  it(
    'AT-3: a plain workflow has Selection and Add tabs in the same single panel',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await openWorkflow(user, 'npqs_visual_sample_draw')
      // View mode (the default) has only the Selection content, so no Add tab.
      await waitFor(() => expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeInTheDocument())
      expect(queryPanelTab('Add')).toBeNull()
      expect(screen.getAllByRole('separator', { name: 'Resize panel' })).toHaveLength(1)
      turnOnEdit()
      await findPanelTab('Selection')
      const tabs = within(screen.getByRole('tablist'))
        .getAllByRole('tab')
        .map((t) => t.textContent?.trim())
      expect(tabs).toEqual(['Selection', 'Add'])
      expect(screen.getAllByRole('separator', { name: 'Resize panel' })).toHaveLength(1)
      expect(queryPanelTab('Task')).toBeNull()
    },
    UI,
  )
})

describe('Design: the shell owns the Task tab in every load state', () => {
  it(
    'while the task workflow’s layout is loading, the Task tab and panel are shown beside "Loading layout…"',
    async () => {
      const { store: inner } = await loadFixture('workspace-npqs')
      const pending = layoutPathFor(REVIEW_WF)!
      const { store } = spyStore(inner, {
        read: (paths: string[]) => (paths.includes(pending) ? new Promise(() => {}) : inner.read(paths)),
      })
      const { user } = await renderOpenedApp(store, 'npqs')
      await openTask(user)
      expect(await findTaskPanel()).toBeInTheDocument()
      expect(isSelectedTab(panelTab('Task'))).toBe(true)
      expect(await screen.findByText('Loading layout…')).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Workflow canvas' })).toBeNull()
    },
    UI,
  )

  it(
    'when the task workflow fails to load, the Task tab and panel are shown beside the load error',
    async () => {
      const { store } = await loadFixture('workspace-npqs', (files) => {
        files[REVIEW_WF] = truncate(files[REVIEW_WF], 10)
      })
      const { user } = await renderOpenedApp(store, 'npqs')
      await openTask(user)
      const panel = await findTaskPanel()
      expect(isSelectedTab(panelTab('Task'))).toBe(true)
      expect(screen.getByRole('tabpanel')).toContainElement(panel)
      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Workflow canvas' })).toBeNull()
      expect(queryPanelTab('Selection')).toBeNull()
    },
    UI,
  )

  it(
    'when the task names a workflow that isn’t there, the Task tab and panel are shown beside the not-found text',
    async () => {
      const { store } = await loadFixture('workspace-npqs', (files) => {
        files[TEMPLATE] = files[TEMPLATE].replace(
          '"workflow_id": "npqs-visual-sample-draw--review-workflow"',
          '"workflow_id": "no-such-workflow"',
        )
      })
      const { user } = await renderOpenedApp(store, 'npqs')
      await openTask(user)
      const panel = await findTaskPanel()
      expect(isSelectedTab(panelTab('Task'))).toBe(true)
      expect(screen.getByRole('tabpanel')).toContainElement(panel)
      await waitFor(() => expect(textOf(document.body)).toMatch(/no-such-workflow/))
      expect(screen.queryByRole('region', { name: 'Workflow canvas' })).toBeNull()
      expect(screen.getAllByRole('tablist')).toHaveLength(1)
    },
    UI,
  )

  it(
    'a plain workflow that fails to load shows no panel at all',
    async () => {
      const { store } = await loadFixture('workspace-npqs', (files) => {
        files[REVIEW_WF] = truncate(files[REVIEW_WF], 10)
      })
      const { user } = await renderOpenedApp(store, 'npqs')
      await user.click(workflowButton('npqs-visual-sample-draw--review-workflow'))
      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(screen.queryByRole('tablist')).toBeNull()
      expect(screen.queryByRole('complementary', { name: 'Inspector' })).toBeNull()
      expect(screen.queryByRole('separator', { name: 'Resize panel' })).toBeNull()
    },
    UI,
  )
})

describe('Design: the panel’s width', () => {
  it('panelWidth clamps the stored width (400 by default) to [320, 45% of the container]; the minimum wins', () => {
    expect([PANEL_MIN_WIDTH, PANEL_DEFAULT_WIDTH, PANEL_MAX_SHARE]).toEqual([320, 400, 0.45])
    expect(panelWidth(null, 1024)).toBe(400)
    expect(panelWidth(1000, 1024)).toBe(460)
    expect(panelWidth(100, 1024)).toBe(320)
    expect(panelWidth(380, 1024)).toBe(380)
    expect(panelWidth(null, 600)).toBe(320)
  })

  function shell(tabs: PanelTab[], active: PanelTab['id'] = tabs[0]?.id ?? 'selection') {
    return render(
      <Theme>
        <SidePanel tabs={tabs} active={active} onActiveChange={() => {}} />
      </Theme>,
    )
  }

  const tab = (id: PanelTab['id'], label: string): PanelTab => ({ id, label, content: <p>{`${label} content`}</p> })

  it('SidePanel renders nothing for no tabs, hides the tab list for one, and shows the first tab for an unknown active', () => {
    const none = shell([])
    expect(none.container.textContent).toBe('')
    none.unmount()

    const one = shell([tab('selection', 'Selection')])
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getByText('Selection content')).toBeInTheDocument()
    one.unmount()

    shell([tab('task', 'Task'), tab('selection', 'Selection')], 'problems')
    expect(screen.getByText('Task content')).toBeInTheDocument()
    expect(screen.queryByText('Selection content')).toBeNull()
  })

  it('the resize handle moves 16 px per arrow key within the limits and remembers the width', async () => {
    const user = userEvent.setup()
    shell([tab('task', 'Task'), tab('selection', 'Selection')])
    const handle = resizeHandle()
    expect(handle).toHaveAttribute('aria-orientation', 'vertical')
    expect(panelWidthNow()).toBe(400)
    handle.focus()
    await user.keyboard('{ArrowLeft}')
    await waitFor(() => expect(panelWidthNow()).toBe(416))
    await user.keyboard('{ArrowRight}{ArrowRight}')
    await waitFor(() => expect(panelWidthNow()).toBe(384))
    for (let i = 0; i < 10; i++) await user.keyboard('{ArrowRight}')
    await waitFor(() => expect(panelWidthNow()).toBe(320))
    expect(localStorage.getItem('workflow-studio.panelWidth')).toBe('320')
  })

  it('a stored width is used, clamped, when the panel next opens; blocked storage opens it at 400', () => {
    localStorage.setItem('workflow-studio.panelWidth', '440')
    const first = shell([tab('task', 'Task'), tab('selection', 'Selection')])
    expect(panelWidthNow()).toBe(440)
    first.unmount()
    localStorage.setItem('workflow-studio.panelWidth', '9000')
    const second = shell([tab('task', 'Task'), tab('selection', 'Selection')])
    expect(panelWidthNow()).toBe(460)
    second.unmount()
    localStorage.setItem('workflow-studio.panelWidth', 'not a number')
    shell([tab('task', 'Task'), tab('selection', 'Selection')])
    expect(panelWidthNow()).toBe(400)
  })
})

// The macro view's canvas stays reachable after the panel tests change tabs.
describe('AT-3: the canvas is never covered by the panel', () => {
  it(
    'AT-3: the canvas region and the panel are siblings, and the canvas is not inside any tab panel',
    async () => {
      const store = createMemoryStore((await loadFixture('workspace-npqs')).files)
      const { user } = await renderOpenedApp(store, 'npqs')
      const viewCanvas = await openWorkflow(user, 'npqs_visual_sample_draw')
      expect(viewCanvas.closest('[role="tabpanel"]')).toBeNull()
      // With Edit, the panel has tabs; the canvas is still outside every tab panel.
      turnOnEdit()
      const tabpanel = await screen.findByRole('tabpanel', {}, { timeout: 3000 })
      const canvas = await findCanvas()
      expect(canvas.closest('[role="tabpanel"]')).toBeNull()
      expect(tabpanel).not.toContainElement(canvas)
    },
    UI,
  )
})
