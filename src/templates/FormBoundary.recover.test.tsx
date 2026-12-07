import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import type { JsonValue } from '@/domain/json/parse'
import { FormBoundary } from '@/templates/FormBoundary'

type JsonObject = { [k: string]: JsonValue }

const good: JsonObject = { type: 'object', properties: { name: { type: 'string', title: 'Name' } } }
const bad: JsonObject = { type: 'object', properties: { name: { type: 'nope' } } }

const draw = (schema: JsonObject, uiSchema: JsonObject | null = null) => (
  <Theme>
    <FormBoundary schema={schema} uiSchema={uiSchema} readonly={false} />
  </Theme>
)

describe('FormBoundary around a broken form', () => {
  it('says why a schema Ajv can’t compile can’t be previewed, and draws the form again once it is fixed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { rerender } = render(draw(bad))
    expect(await screen.findByRole('alert', undefined, { timeout: 10_000 })).toHaveTextContent(
      /This form can’t be previewed: the schema doesn’t compile/,
    )
    rerender(draw(good))
    expect(await screen.findByLabelText(/^Name/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says so in place when the UI schema names an element no renderer draws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(draw(good, { type: 'Spiral', elements: [] }))
    expect(await screen.findByText(/No applicable renderer found/, undefined, { timeout: 10_000 })).toBeInTheDocument()
  })
})
