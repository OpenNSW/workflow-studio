// Opening step templates and render configs from the workspace list, and coming back to the same bundle and tab.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there). Only the StudioClient is faked.
import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { loadFixture, renderOpenedApp } from '@/test/acceptance/canvasApp'
import { crumbButton } from '@/test/acceptance/drilldownApp'
import { editToggle } from '@/test/acceptance/editMode'

const UI = 30_000
const STEP = 'npqs-visual-sample-draw--officer-review'
const RENDER = 'npqs-visual-sample-draw--review:render'

const rowButton = (kind: string, id: string): HTMLElement | undefined =>
  screen.queryAllByRole('button').find((b) => b.dataset.artifactKind === kind && b.dataset.artifactId === id)

/** The text fields of a template form; read-only ones still count. */
const boxes = (form: HTMLElement): HTMLElement[] => within(form).queryAllByRole('textbox')

describe('opening templates from the workspace list', () => {
  it(
    'opens a step template from the Step templates tab in view mode, and Edit makes it editable',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await user.click(screen.getByRole('tab', { name: /^Step templates/ }))
      await user.click(rowButton('subtask_template', STEP)!)

      const form = await screen.findByRole('form', { name: `Step template ${STEP}` }, { timeout: 5000 })
      expect(editToggle()).toHaveAttribute('aria-pressed', 'false')
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
      expect(boxes(form).length).toBeGreaterThan(0)
      for (const box of boxes(form)) expect(box).toHaveAttribute('readonly')

      await user.click(editToggle()!)
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument())
      for (const box of boxes(screen.getByRole('form', { name: `Step template ${STEP}` })))
        expect(box).not.toHaveAttribute('readonly')
    },
    UI,
  )

  it(
    'opens a render config from the Render configs tab in view mode',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await user.click(screen.getByRole('tab', { name: /^Render configs/ }))
      await user.click(rowButton('generic_template', RENDER)!)
      await screen.findByRole('form', { name: `Render config ${RENDER}` }, { timeout: 5000 })
      expect(editToggle()).toHaveAttribute('aria-pressed', 'false')
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
    },
    UI,
  )

  it(
    'comes back to the same tab after opening a step template',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await user.click(screen.getByRole('tab', { name: /^Step templates/ }))
      await user.click(rowButton('subtask_template', STEP)!)
      await screen.findByRole('form', { name: `Step template ${STEP}` }, { timeout: 5000 })
      await user.click(crumbButton('npqs'))
      await waitFor(() =>
        expect(screen.getByRole('tab', { name: /^Step templates/ })).toHaveAttribute('aria-selected', 'true'),
      )
      expect(rowButton('subtask_template', STEP)).toBeVisible()
    },
    UI,
  )

  it(
    'leaves forms and Markdown templates as plain rows under Other files',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await user.click(screen.getByRole('tab', { name: /^Other files/ }))
      const panel = screen.getByRole('tabpanel', { name: /^Other files/ })
      expect(within(panel).queryAllByRole('button')).toEqual([])
      expect(within(panel).getByRole('heading', { level: 4, name: /^Forms/ })).toBeInTheDocument()
      expect(within(panel).getByRole('heading', { level: 4, name: /^Markdown templates/ })).toBeInTheDocument()
    },
    UI,
  )
})
