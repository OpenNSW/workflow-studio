// Acceptance tests for #21b's view mode (the human's request, newest Decisions line in spec.md): workflow, task and
// workspace views open in view mode with no editing controls; the header's one "Edit" toggle (aria-pressed) shows them;
// turning it off with unsaved changes asks first. Edit mode is per view and isn't restored from the address.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), through the app over a spying memory store;
// only the StudioClient is faked.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { App } from '@/App'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import { openWorkspace } from '@/domain/workspace'
import {
  findCanvas,
  inspector,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  ROOT,
  textOf,
  waitForNodes,
} from '@/test/acceptance/canvasApp'
import { findStepSection, findTaskPanel, openReviewTask, openTaskButton } from '@/test/acceptance/drilldownApp'
import { editToggle, isEditing } from '@/test/acceptance/editMode'
import { spyStore } from '@/test/acceptance/spyStore'

const UI = 30_000
const MACRO = 'npqs_visual_sample_draw'
const MACRO_NAME = 'NPQS Draw Sample (Visual Inspection)'
const TASK_ID = 'npqs-visual-sample-draw--review'
const RENDER_ID = 'npqs-visual-sample-draw--review:render'
/** The editor's own text fields: the form's textboxes outside the render preview, which shows what an officer sees. */
const editorBoxes = (form: HTMLElement): HTMLElement[] =>
  within(form)
    .getAllByRole('textbox')
    .filter((box) => box.closest('section[aria-label="Preview"]') === null)

const toggle = (): HTMLElement => {
  const t = editToggle()
  expect(t, 'the header’s Edit toggle').not.toBeNull()
  return t!
}
const editingToolbar = (): HTMLElement | null => screen.queryByRole('toolbar', { name: 'Workflow editing' })
const textboxIn = (container: HTMLElement, label: string): HTMLElement | null =>
  within(container).queryByLabelText(label, { exact: true })
const discardDialog = (): HTMLElement | null => screen.queryByRole('alertdialog', { name: 'Discard unsaved changes?' })

async function openSpiedMacro() {
  const { store: inner, files } = await loadFixture('workspace-npqs')
  const { store, calls } = spyStore(inner)
  const { user } = await renderOpenedApp(store, 'npqs')
  const canvas = await openWorkflow(user, MACRO)
  await waitForNodes(canvas, 'TASK review_application')
  return { user, canvas, store, calls, files }
}

describe('Edit toggle: view mode shows no editing controls', () => {
  it(
    'Edit toggle: a workflow opens in view mode; no toolbar, no Add tab, values as text, and Open task still works',
    async () => {
      const { user, canvas } = await openSpiedMacro()
      expect(toggle()).toHaveAttribute('aria-pressed', 'false')
      expect(toggle()).toHaveAccessibleName('Edit')
      expect(editingToolbar()).toBeNull()
      expect(screen.queryByRole('tab', { name: 'Add' })).toBeNull()
      expect(screen.queryByRole('region', { name: 'Palette' })).toBeNull()
      await waitFor(() => expect(textOf(inspector())).toContain(MACRO_NAME))
      expect(textboxIn(inspector(), 'Workflow name')).toBeNull()
      expect(within(inspector()).queryAllByRole('textbox')).toEqual([])

      await user.click(node(canvas, 'TASK review_application'))
      await waitFor(() => expect(textOf(inspector())).toContain('npqs-visual-sample-draw--review'))
      expect(textboxIn(inspector(), 'Node id')).toBeNull()
      expect(within(inspector()).queryAllByRole('textbox')).toEqual([])
      expect(within(inspector()).queryByRole('button', { name: /delete/i })).toBeNull()

      // Alt+arrow (#5's move) and Delete change nothing in view mode.
      const before = node(canvas, 'TASK review_application').getAttribute('data-x')
      node(canvas, 'TASK review_application').focus()
      await user.keyboard('{Alt>}{ArrowRight}{/Alt}')
      await user.keyboard('{Delete}')
      expect(node(canvas, 'TASK review_application').getAttribute('data-x')).toBe(before)
      expect(editingToolbar()).toBeNull()

      // Navigation is not editing: Open task works in view mode.
      await user.click(openTaskButton())
      expect(await findTaskPanel()).toBeInTheDocument()
    },
    UI,
  )

  it(
    'Edit toggle: the task view in view mode offers no "Edit task template", "Edit render config" or "Edit step template"',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel, canvas } = await openReviewTask(user)
      expect(toggle()).toHaveAttribute('aria-pressed', 'false')
      expect(within(panel).getByRole('region', { name: 'Task template' })).toBeInTheDocument()
      expect(within(panel).queryByRole('button', { name: 'Edit task template' })).toBeNull()
      expect(within(panel).queryByRole('button', { name: 'Edit render config' })).toBeNull()
      expect(screen.queryByRole('tab', { name: 'Add' })).toBeNull()

      await user.click(node(canvas, 'TASK userform'))
      const step = await findStepSection()
      await waitFor(() => expect(textOf(step)).toContain('npqs-visual-sample-draw--officer-review'))
      expect(within(step).queryByRole('button', { name: 'Edit step template' })).toBeNull()
      expect(editingToolbar()).toBeNull()
    },
    UI,
  )

  it(
    'Edit toggle: the workspace screen has the toggle and offers "New workflow" only once it is pressed',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      expect(toggle()).toHaveAttribute('aria-pressed', 'false')
      expect(screen.queryByRole('button', { name: 'New workflow' })).toBeNull()
      await user.click(toggle())
      expect(toggle()).toHaveAttribute('aria-pressed', 'true')
      expect(await screen.findByRole('button', { name: 'New workflow' })).toBeInTheDocument()
    },
    UI,
  )
})

describe('Edit toggle: Edit shows the editing controls', () => {
  it(
    'Edit toggle: pressing Edit on the workflow shows the toolbar, the Add tab and editable fields; pressing it again hides them',
    async () => {
      const { user } = await openSpiedMacro()
      await user.click(toggle())
      expect(toggle()).toHaveAttribute('aria-pressed', 'true')
      expect(await screen.findByRole('toolbar', { name: 'Workflow editing' }, { timeout: 3000 })).toBeInTheDocument()
      expect(screen.getByRole('tab', { name: 'Add' })).toBeInTheDocument()
      const name = await within(inspector()).findByLabelText<HTMLInputElement>('Workflow name', { exact: true })
      expect(name.value).toBe(MACRO_NAME)

      await user.click(node(await findCanvas(), 'TASK review_application'))
      expect(await within(inspector()).findByLabelText<HTMLInputElement>('Node id', { exact: true })).toHaveValue(
        'review_application',
      )

      // Off again with nothing unsaved: no question, and the controls go.
      await user.click(toggle())
      expect(discardDialog()).toBeNull()
      await waitFor(() => expect(editingToolbar()).toBeNull())
      expect(toggle()).toHaveAttribute('aria-pressed', 'false')
      expect(screen.queryByRole('tab', { name: 'Add' })).toBeNull()
      expect(textboxIn(inspector(), 'Node id')).toBeNull()
    },
    UI,
  )

  it(
    'Edit toggle: in the task view, Edit shows "Edit task template", "Edit render config" and "Edit step template"',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await openReviewTask(user)
      await user.click(toggle())
      const panel = await findTaskPanel()
      expect(await within(panel).findByRole('button', { name: 'Edit task template' })).toBeInTheDocument()
      expect(within(panel).getByRole('button', { name: 'Edit render config' })).toBeInTheDocument()
      await user.click(node(await findCanvas(), 'TASK userform'))
      const step = await findStepSection()
      expect(await within(step).findByRole('button', { name: 'Edit step template' })).toBeInTheDocument()
    },
    UI,
  )

  it(
    'Edit toggle: a template screen opened from an id link in view mode is read-only; pressing Edit makes it editable',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      expect(toggle()).toHaveAttribute('aria-pressed', 'false')
      await user.click(within(panel).getByRole('button', { name: RENDER_ID }))
      const name = `Render config ${RENDER_ID}`
      const readOnly = await screen.findByRole('form', { name }, { timeout: 5000 })

      // Opened from view mode, the template screen is read-only: text fields can be selected but not changed.
      expect(toggle()).toHaveAttribute('aria-pressed', 'false')
      expect(editorBoxes(readOnly).length).toBeGreaterThan(0)
      for (const box of editorBoxes(readOnly)) expect(box).toHaveAttribute('readonly')
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()

      await user.click(toggle())
      expect(toggle()).toHaveAttribute('aria-pressed', 'true')
      await waitFor(() => {
        const form = screen.getByRole('form', { name })
        expect(editorBoxes(form).length).toBeGreaterThan(0)
        for (const box of editorBoxes(form)) {
          expect(box).not.toHaveAttribute('readonly')
          expect(box).toBeEnabled()
        }
      })
      expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
    },
    UI,
  )

  it(
    'Edit toggle: "Edit task template" opens the template screen in edit mode',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await openReviewTask(user)
      await user.click(toggle())
      const panel = await findTaskPanel()
      await user.click(await within(panel).findByRole('button', { name: 'Edit task template' }))
      const form = await screen.findByRole('form', { name: `Task template ${TASK_ID}` }, { timeout: 5000 })
      expect(toggle()).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
      expect(editorBoxes(form).length).toBeGreaterThan(0)
      for (const box of editorBoxes(form)) {
        expect(box).not.toHaveAttribute('readonly')
        expect(box).toBeEnabled()
      }
    },
    UI,
  )
})

describe('Edit toggle: a workflow made with New workflow opens in edit mode', () => {
  it(
    'Edit toggle: after Create, the new workflow’s canvas shows with Edit pressed and the editing toolbar',
    async () => {
      const { store: inner } = await loadFixture('workspace-npqs')
      const { store, calls } = spyStore(inner)
      const { user } = await renderOpenedApp(store, 'npqs')
      await user.click(toggle())
      await user.click(await screen.findByRole('button', { name: 'New workflow' }))
      const dialog = await screen.findByRole('dialog')
      await user.selectOptions(within(dialog).getByLabelText('Bundle'), 'npqs')
      await user.type(within(dialog).getByLabelText('Workflow id'), 'npqs-new-flow')
      await user.click(within(dialog).getByRole('button', { name: 'Create' }))
      await waitFor(() => expect(calls).toHaveLength(1))

      await waitForNodes(await findCanvas(), 'START start')
      await waitFor(() => expect(toggle()).toHaveAttribute('aria-pressed', 'true'))
      expect(await screen.findByRole('toolbar', { name: 'Workflow editing' }, { timeout: 3000 })).toBeInTheDocument()
      expect(screen.getByRole('tab', { name: 'Add' })).toBeInTheDocument()
    },
    UI,
  )
})

describe('Edit toggle: turning Edit off with unsaved changes asks first', () => {
  it(
    'Edit toggle: Keep editing stays in edit mode with the change; Discard changes leaves edit mode and drops it; nothing is written',
    async () => {
      const { user, calls, store, files } = await openSpiedMacro()
      await user.click(toggle())
      const name = await within(inspector()).findByLabelText<HTMLInputElement>('Workflow name', { exact: true })
      await user.clear(name)
      await user.type(name, 'Renamed draw{Enter}')
      await waitFor(() => expect(within(editingToolbar()!).getByRole('status')).toHaveTextContent(/unsaved changes/i))

      await user.click(toggle())
      let ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Keep editing' }))
      await waitFor(() => expect(discardDialog()).toBeNull())
      expect(toggle()).toHaveAttribute('aria-pressed', 'true')
      expect(within(inspector()).getByLabelText<HTMLInputElement>('Workflow name', { exact: true }).value).toBe(
        'Renamed draw',
      )
      expect(within(editingToolbar()!).getByRole('status')).toHaveTextContent(/unsaved changes/i)

      await user.click(toggle())
      ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Discard changes' }))
      await waitFor(() => expect(discardDialog()).toBeNull())
      await waitFor(() => expect(toggle()).toHaveAttribute('aria-pressed', 'false'))
      expect(editingToolbar()).toBeNull()
      await waitFor(() => expect(textOf(inspector())).toContain(MACRO_NAME))
      expect(textOf(inspector())).not.toContain('Renamed draw')

      // Back in edit mode, the discarded change is gone.
      await user.click(toggle())
      const again = await within(inspector()).findByLabelText<HTMLInputElement>('Workflow name', { exact: true })
      expect(again.value).toBe(MACRO_NAME)
      expect(calls).toHaveLength(0)
      expect(store.files()).toEqual(files)
    },
    UI,
  )
})

describe('Edit toggle: edit mode is per view and not restored from the address', () => {
  it(
    'Edit toggle: a view opened from an editing view starts in view mode; going back finds the first still editing',
    async () => {
      const { user, canvas } = await openSpiedMacro()
      await user.click(toggle())
      await screen.findByRole('toolbar', { name: 'Workflow editing' }, { timeout: 3000 })
      await user.click(node(canvas, 'TASK review_application'))
      await user.click(await within(inspector()).findByRole('button', { name: /^Open task\b/ }))
      await findTaskPanel()
      await waitFor(() => expect(toggle()).toHaveAttribute('aria-pressed', 'false'))
      expect(editingToolbar()).toBeNull()

      const nav = screen.getByRole('navigation', { name: 'Breadcrumb' })
      const macroCrumb = nav.querySelector<HTMLElement>(`[data-crumb="${MACRO}"] button`)
      expect(macroCrumb).not.toBeNull()
      await user.click(macroCrumb!)
      await waitForNodes(await findCanvas(), 'TASK review_application')
      await waitFor(() => expect(isEditing()).toBe(true))
    },
    UI,
  )

  it(
    'Edit toggle: a reload with the same address opens the view in view mode',
    async () => {
      const { user } = await openSpiedMacro()
      await user.click(toggle())
      expect(toggle()).toHaveAttribute('aria-pressed', 'true')
      const address = window.location.href
      expect(address).not.toBe(`${window.location.origin}/`)
      expect(address.toLowerCase()).not.toMatch(/edit/)

      cleanup()
      window.history.replaceState(null, '', address)
      const { store } = await loadFixture('workspace-npqs')
      const workspace = await openWorkspace(store)
      const opened: OpenedWorkspace = { root: ROOT, selectedBundle: 'npqs', store, workspace }
      const client: StudioClient = {
        open: vi.fn(() => Promise.resolve(opened)),
        create: vi.fn(() => Promise.reject(new Error('create is not part of these tests'))),
      }
      render(<App client={client} initialPath={ROOT} />)
      await waitForNodes(await findCanvas(), 'TASK review_application')
      expect(toggle()).toHaveAttribute('aria-pressed', 'false')
      expect(editingToolbar()).toBeNull()
    },
    UI,
  )
})
