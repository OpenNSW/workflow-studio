// The form screen: opened from the workspace list, its preview controls, and live preview in edit mode.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there). Only the StudioClient is faked.
import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { loadFixture, renderOpenedApp } from '@/test/acceptance/canvasApp'
import { editToggle } from '@/test/acceptance/editMode'
import { spyStore } from '@/test/acceptance/spyStore'
import { REQUIRED_FIELDS_NOTE } from '@/templates/FormPreview'

const UI = 30_000
const FORM = 'npqs-visual-sample-draw--officer-draw-form'
const STEPPER = 'npqs-apply-phyto-cert--officer-view-form'

const rowButton = (id: string): HTMLElement | undefined =>
  screen
    .queryAllByRole('button')
    .find((b) => b.dataset.artifactKind === 'generic_template' && b.dataset.artifactId === id)

async function openForm(id: string) {
  const { store: inner, files } = await loadFixture('workspace-npqs')
  const { store, calls } = spyStore(inner)
  const { user } = await renderOpenedApp(store, 'npqs')
  await user.click(screen.getByRole('tab', { name: /^Forms/ }))
  await user.click(rowButton(id)!)
  const form = await screen.findByRole('form', { name: `Form ${id}` }, { timeout: 5000 })
  const preview = within(form).getByRole('region', { name: 'Form preview' })
  return { user, calls, files, form, preview }
}

describe('the form screen', () => {
  it(
    'opens a form from the Forms tab in view mode, drawn as the trader sees it, with its JSON read-only beside it',
    async () => {
      const { form, preview } = await openForm(FORM)
      expect(editToggle()).toHaveAttribute('aria-pressed', 'false')
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
      const date = await within(preview).findByLabelText(/^Date Sample Drawn/, undefined, { timeout: 10_000 })
      expect(date).toBeEnabled()
      const json = within(form).getByRole('complementary', { name: 'Form JSON' })
      expect(within(json).getByLabelText('Schema')).toHaveAttribute('readonly')
      expect(within(json).getByLabelText<HTMLTextAreaElement>('Schema').value).toContain('"draw_date"')
      expect(within(json).getByText('Record Sample Drawn At Site (Visual Inspection)')).toBeInTheDocument()
    },
    UI,
  )

  it(
    'shows validation, fills sample data, and resets, without writing anything',
    async () => {
      const { user, calls, preview } = await openForm(FORM)
      const comments = await within(preview).findByLabelText(/^Sample Collection Observations/, undefined, {
        timeout: 10_000,
      })
      await user.type(comments, 'typed in the preview')
      expect(comments).toHaveValue('typed in the preview')

      expect(within(preview).queryByText(REQUIRED_FIELDS_NOTE)).toBeNull()
      await user.click(within(preview).getByRole('switch', { name: 'Show validation' }))
      expect(await within(preview).findByText(REQUIRED_FIELDS_NOTE)).toBeInTheDocument()
      expect(within(preview).getByText('Date Sample Drawn is required')).toBeInTheDocument()

      await user.click(within(preview).getByRole('switch', { name: 'Sample data' }))
      await waitFor(() =>
        expect(within(preview).getByLabelText(/^Assigned Sample Number/)).toHaveValue(
          'TNSW/NPQS/SEA-CMB/PC/2026/000001',
        ),
      )
      expect(within(preview).getByLabelText(/^Sample Collection Observations/)).toHaveValue(
        'Drawn 500g of Monstera leaf samples directly from the cold warehouse containers.',
      )
      await waitFor(() => expect(within(preview).queryByText(REQUIRED_FIELDS_NOTE)).toBeNull())

      await user.click(within(preview).getByRole('switch', { name: 'Sample data' }))
      await user.click(within(preview).getByRole('button', { name: 'Reset' }))
      await waitFor(() => expect(within(preview).getByLabelText(/^Sample Collection Observations/)).toHaveValue(''))
      expect(within(preview).getByRole('switch', { name: 'Show validation' })).not.toBeChecked()
      expect(calls).toEqual([])
    },
    UI,
  )

  it(
    'draws a stepper form as steps',
    async () => {
      const { preview } = await openForm(STEPPER)
      expect(await within(preview).findByRole('button', { name: 'Continue' }, { timeout: 10_000 })).toBeInTheDocument()
    },
    UI,
  )

  it(
    'in edit mode, follows the schema as it is typed, keeps the last good form while the JSON doesn’t parse, and saves',
    async () => {
      const { user, calls, preview: viewed } = await openForm(FORM)
      await within(viewed).findByLabelText(/^Date Sample Drawn/, undefined, { timeout: 10_000 })
      await user.click(editToggle()!)
      // Edit mode draws the screen again, from the file.
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument())
      const editable = screen.getByRole('form', { name: `Form ${FORM}` })
      const preview = within(editable).getByRole('region', { name: 'Form preview' })
      const schemaBox = within(editable).getByLabelText<HTMLTextAreaElement>('Schema')
      expect(schemaBox).not.toHaveAttribute('readonly')
      await within(preview).findByLabelText(/^Date Sample Drawn/, undefined, { timeout: 10_000 })

      fireEvent.change(schemaBox, { target: { value: schemaBox.value.replace('Date Sample Drawn', 'Drawn on') } })
      expect(await within(preview).findByLabelText(/^Drawn on/, undefined, { timeout: 5000 })).toBeInTheDocument()
      expect(within(editable).getByRole('status')).toHaveTextContent('Unsaved changes')

      fireEvent.change(schemaBox, { target: { value: '{ "type": ' } })
      expect(await within(editable).findByText(/doesn’t parse, so the preview shows the last form/)).toBeInTheDocument()
      expect(within(preview).getByLabelText(/^Drawn on/)).toBeInTheDocument()
      expect(within(editable).getByText(/^line \d+, column \d+/)).toBeInTheDocument()

      fireEvent.change(schemaBox, {
        target: {
          value: JSON.stringify({
            type: 'object',
            properties: {
              sample_number: { type: 'string' },
              draw_date: { type: 'string', title: 'Only' },
              draw_comments: { type: 'string' },
            },
          }),
        },
      })
      expect(await within(preview).findByLabelText(/^Only/, undefined, { timeout: 5000 })).toBeInTheDocument()
      await user.click(within(editable).getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(JSON.stringify(calls[0])).toContain('Only')
    },
    UI,
  )
})
