import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import FormPreview from '@/templates/FormPreview'

const schema = {
  type: 'object',
  required: ['name'],
  properties: { name: { type: 'string' }, locked: { type: 'string', readOnly: true } },
}

describe('FormPreview', () => {
  it('draws the schema’s fields with their required marks', () => {
    render(<FormPreview schema={schema} uiSchema={null} readonly={false} />)
    expect(screen.getByLabelText(/^Name/)).toBeEnabled()
    expect(screen.getByLabelText(/^Name\*/)).toBeInTheDocument()
    expect(screen.getByLabelText(/^Locked/)).toBeDisabled()
  })

  it('disables every control when readonly', () => {
    render(<FormPreview schema={schema} uiSchema={null} readonly />)
    expect(screen.getByLabelText(/^Name/)).toBeDisabled()
  })

  it('follows a ui schema, and keeps what is typed locally without validating it', async () => {
    const ui = { type: 'VerticalLayout', elements: [{ type: 'Control', scope: '#/properties/name', label: 'Who' }] }
    render(<FormPreview schema={schema} uiSchema={ui} readonly={false} />)
    expect(screen.queryByLabelText(/^Locked/)).toBeNull()
    const input = screen.getByLabelText(/^Who/)
    await userEvent.setup().type(input, 'abc')
    expect(input).toHaveValue('abc')
  })
})
