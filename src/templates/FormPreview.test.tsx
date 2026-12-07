import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { ReactNode } from 'react'
import type { JsonValue } from '@/domain/json/parse'
import FormPreview, { REQUIRED_FIELDS_NOTE, type FormPreviewProps } from '@/templates/FormPreview'

type JsonObject = { [k: string]: JsonValue }

const schema: JsonObject = {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string', title: 'Name' },
    count: { type: 'integer', title: 'Count', default: 3 },
    locked: { type: 'string', title: 'Locked', readOnly: true },
  },
}

const draw = (props: Partial<FormPreviewProps> = {}, wrap = (n: ReactNode) => <Theme>{n}</Theme>) =>
  render(wrap(<FormPreview schema={schema} uiSchema={null} readonly={false} {...props} />))

describe('FormPreview', () => {
  it('draws each control with the OpenNSW radix renderers, required marks and read-only fields included', () => {
    draw()
    const name = screen.getByLabelText(/^Name/)
    expect(name).toHaveClass('rt-TextFieldInput')
    expect(name).toBeEnabled()
    expect(name.closest('.rt-Flex')?.querySelector('label')).toHaveTextContent('Name *')
    expect(screen.getByLabelText(/^Locked/)).toBeDisabled()
  })

  it('fills in the schema’s defaults, as Ajv does with useDefaults', () => {
    draw()
    expect(screen.getByLabelText(/^Count/)).toHaveValue(3)
  })

  it('keeps what is typed in the preview', async () => {
    draw()
    const name = screen.getByLabelText(/^Name/)
    await userEvent.setup().type(name, 'abc')
    expect(name).toHaveValue('abc')
  })

  it('hides errors until asked, then shows them with the portal’s note', async () => {
    const { rerender } = draw()
    expect(screen.queryByText('Name is required')).toBeNull()
    expect(screen.queryByText(REQUIRED_FIELDS_NOTE)).toBeNull()
    rerender(
      <Theme>
        <FormPreview schema={schema} uiSchema={null} readonly={false} showErrors />
      </Theme>,
    )
    expect(await screen.findByText('Name is required')).toBeInTheDocument()
    expect(screen.getByText(REQUIRED_FIELDS_NOTE)).toBeInTheDocument()
  })

  it('counts a required field typed and cleared again as missing', async () => {
    draw({ showErrors: true })
    const user = userEvent.setup()
    const name = screen.getByLabelText(/^Name/)
    await user.type(name, 'x')
    await waitFor(() => expect(screen.queryByText(REQUIRED_FIELDS_NOTE)).toBeNull())
    await user.clear(name)
    expect(await screen.findByText(REQUIRED_FIELDS_NOTE)).toBeInTheDocument()
    expect(await screen.findByText('Name is required')).toBeInTheDocument()
  })

  it('resolves $data references, and words a date-order error with both titles', async () => {
    const dates: JsonObject = {
      type: 'object',
      properties: {
        from: { type: 'string', format: 'date', title: 'Start', formatMaximum: { $data: '1/to' } },
        to: { type: 'string', format: 'date', title: 'End' },
      },
    }
    draw({ schema: dates, seed: { from: '2026-05-02', to: '2026-05-01' }, showErrors: true })
    expect(await screen.findByText('Start cannot be later than End')).toBeInTheDocument()
  })

  it('draws a read-only form with every control disabled, marked for review', () => {
    const { container } = draw({ readonly: true })
    expect(screen.getByLabelText(/^Name/)).toBeDisabled()
    expect(container.querySelector('[data-form-review]')).not.toBeNull()
  })

  it('starts again from a new seed', async () => {
    const { rerender } = draw({ seed: { name: 'first' } })
    const user = userEvent.setup()
    await user.type(screen.getByLabelText(/^Name/), '!')
    expect(screen.getByLabelText(/^Name/)).toHaveValue('first!')
    rerender(
      <Theme>
        <FormPreview schema={schema} uiSchema={null} readonly={false} seed={{ name: 'second' }} />
      </Theme>,
    )
    await waitFor(() => expect(screen.getByLabelText(/^Name/)).toHaveValue('second'))
  })

  it('draws a stepper UI schema as steps, and reports a refused Continue through FormStepsProvider', async () => {
    const onShowErrors = vi.fn()
    const stepper: JsonObject = {
      type: 'Categorization',
      options: { variant: 'stepper' },
      elements: [
        { type: 'Category', label: 'First', elements: [{ type: 'Control', scope: '#/properties/name' }] },
        { type: 'Category', label: 'Second', elements: [{ type: 'Control', scope: '#/properties/count' }] },
      ],
    }
    draw({ uiSchema: stepper, onShowErrors })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onShowErrors).toHaveBeenCalled()
    await user.type(screen.getByLabelText(/^Name/), 'x')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByLabelText(/^Count/)).toBeInTheDocument()
  })

  it('throws a readable error for a schema Ajv can’t compile', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => draw({ schema: { type: 'object', properties: { a: { type: 'nope' } } } })).toThrow(
      /the schema doesn’t compile/,
    )
  })

  it('offers the workspace’s static data in a search field', async () => {
    const search: JsonObject = {
      type: 'object',
      properties: {
        country: {
          type: 'string',
          title: 'Country',
          'x-search': {
            service: 'static-data',
            mode: 'small-list',
            displayTemplate: '{name}',
            params: { id: 'countries' },
          },
        },
      },
    }
    const lookup = (id: string) => (id === 'countries' ? [{ const: 'LK', title: 'Sri Lanka' }] : null)
    draw({ schema: search, seed: { country: 'LK' }, staticData: lookup })
    expect(await screen.findByDisplayValue('Sri Lanka')).toBeInTheDocument()
  })
})
