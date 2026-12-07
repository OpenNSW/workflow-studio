import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'

vi.mock('@/templates/FormPreview', () => {
  throw new Error('chunk is gone')
})

describe('FormBoundary when the preview code does not load', () => {
  it('says so and offers to try again', async () => {
    const { FormBoundary } = await import('@/templates/FormBoundary')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <Theme>
        <FormBoundary schema={{}} uiSchema={null} readonly={false} />
      </Theme>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load the form preview')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
