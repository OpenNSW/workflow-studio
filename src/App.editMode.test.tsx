// View mode is the default; the Edit toggle in the header turns on the editing controls of the view that is shown.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { App } from '@/App'
import userEvent from '@testing-library/user-event'
import { loadFixture, openWorkflow, renderOpenedApp, waitForNodes, workflowButton } from '@/test/acceptance/canvasApp'
import { findStepSection, openReviewTask } from '@/test/acceptance/drilldownApp'

const UI = 30_000
const MACRO = 'npqs_visual_sample_draw'

const editToggle = (): HTMLElement => screen.getByRole('button', { name: 'Edit' })
const toolbar = () => screen.queryByRole('toolbar', { name: 'Workflow editing' })
const nameField = () => screen.queryByLabelText('Workflow name')

async function startEditing(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(editToggle())
  expect(editToggle()).toHaveAttribute('aria-pressed', 'true')
}

describe('view mode and edit mode', () => {
  it(
    'opens a workflow in view mode: no toolbar, no Add tab, no editable fields; Edit shows them, and pressing it again hides them',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const canvas = await openWorkflow(user, MACRO)
      await waitForNodes(canvas, 'START start')
      expect(editToggle()).toHaveAttribute('aria-pressed', 'false')
      expect(toolbar()).toBeNull()
      expect(screen.queryByRole('tab', { name: 'Add' })).toBeNull()
      expect(nameField()).toBeNull()
      expect(screen.getByText('Workflow')).toBeInTheDocument()

      await startEditing(user)
      expect(await screen.findByRole('toolbar', { name: 'Workflow editing' })).toBeInTheDocument()
      expect(screen.getByRole('tab', { name: 'Add' })).toBeInTheDocument()
      expect(nameField()).not.toBeNull()

      await user.click(editToggle())
      await waitFor(() => expect(toolbar()).toBeNull())
      expect(editToggle()).toHaveAttribute('aria-pressed', 'false')
      expect(screen.queryByRole('tab', { name: 'Add' })).toBeNull()
    },
    UI,
  )

  it(
    'asks before edit mode goes off with unsaved changes: Keep editing stays in edit mode, Discard changes leaves it',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const canvas = await openWorkflow(user, MACRO)
      await waitForNodes(canvas, 'START start')
      await startEditing(user)
      const field = await screen.findByLabelText('Workflow name')
      await user.clear(field)
      await user.type(field, 'Edited{Enter}')
      await waitFor(() => expect(screen.getByText(/unsaved/i)).toBeInTheDocument())

      await user.click(editToggle())
      let ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Keep editing' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      expect(editToggle()).toHaveAttribute('aria-pressed', 'true')
      expect(toolbar()).not.toBeNull()

      await user.click(editToggle())
      ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Discard changes' }))
      await waitFor(() => expect(editToggle()).toHaveAttribute('aria-pressed', 'false'))
      expect(toolbar()).toBeNull()
    },
    UI,
  )

  it(
    'hides the template edit buttons in view mode, keeps the id links, and shows the buttons once Edit is on',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      expect(screen.queryByRole('button', { name: 'Edit task template' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Edit render config' })).toBeNull()
      expect(within(panel).getByRole('button', { name: 'npqs-visual-sample-draw--review:render' })).toBeInTheDocument()

      await startEditing(user)
      expect(await screen.findByRole('button', { name: 'Edit task template' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Edit render config' })).toBeInTheDocument()
    },
    UI,
  )

  it(
    'follows an id link in view mode: a render config id opens its editor, still in view mode',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      await user.click(within(panel).getByRole('button', { name: 'npqs-visual-sample-draw--review:render' }))
      expect(
        await screen.findByRole('form', { name: 'Render config npqs-visual-sample-draw--review:render' }),
      ).toBeInTheDocument()
      expect(editToggle()).toHaveAttribute('aria-pressed', 'false')
    },
    UI,
  )

  it(
    'hides the step template edit button in view mode',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { canvas } = await openReviewTask(user)
      await user.click(canvas.querySelector<HTMLElement>('[aria-label="TASK userform"]')!)
      const step = await findStepSection()
      expect(within(step).queryByRole('button', { name: 'Edit step template' })).toBeNull()
    },
    UI,
  )

  it(
    'offers New workflow on the workspace screen only in edit mode',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await waitFor(() => expect(workflowButton(MACRO)).toBeInTheDocument())
      expect(screen.queryByRole('button', { name: 'New workflow' })).toBeNull()
      await startEditing(user)
      expect(screen.getByRole('button', { name: 'New workflow' })).toBeInTheDocument()
    },
    UI,
  )

  it(
    'opens a template editor read-only in view mode, editable once Edit is on, and asks before Edit goes off with a draft',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      await user.click(within(panel).getByRole('button', { name: 'npqs-visual-sample-draw--review:render' }))
      const form = await screen.findByRole('form', { name: 'Render config npqs-visual-sample-draw--review:render' })
      expect(editToggle()).toHaveAttribute('aria-pressed', 'false')
      expect(within(form).queryByRole('button', { name: 'Save' })).toBeNull()

      await startEditing(user)
      const editable = await screen.findByRole('form', { name: 'Render config npqs-visual-sample-draw--review:render' })
      expect(within(editable).getByRole('button', { name: 'Save' })).toBeInTheDocument()
      const title = within(editable).getAllByRole('textbox')[0]
      await user.clear(title)
      await user.type(title, 'Edited{Enter}')
      await user.click(editToggle())
      const ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Discard changes' }))
      await waitFor(() => expect(editToggle()).toHaveAttribute('aria-pressed', 'false'))
      const after = screen.getByRole('form', { name: 'Render config npqs-visual-sample-draw--review:render' })
      expect(within(after).queryByRole('button', { name: 'Save' })).toBeNull()
      expect(within(after).getAllByRole('textbox')[0]).not.toHaveValue('Edited')
    },
    UI,
  )

  it('has no Edit toggle on the start screen', () => {
    const client = {
      open: () => Promise.reject(new Error('unused')),
      create: () => Promise.reject(new Error('unused')),
    }
    render(<App client={client} />)
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  })

  it(
    'opens a template in edit mode from "Edit render config", and read-only from an id link',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await openReviewTask(user)
      await startEditing(user)
      await user.click(await screen.findByRole('button', { name: 'Edit render config' }))
      const form = await screen.findByRole('form', { name: 'Render config npqs-visual-sample-draw--review:render' })
      expect(editToggle()).toHaveAttribute('aria-pressed', 'true')
      expect(within(form).getByRole('button', { name: 'Save' })).toBeInTheDocument()
    },
    UI,
  )
})
