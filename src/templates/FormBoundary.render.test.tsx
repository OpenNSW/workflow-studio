import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'

vi.mock('@/templates/FormPreview', () => ({
  default: () => {
    throw new Error('cannot draw this')
  },
}))

describe('FormBoundary when the form can not be drawn', () => {
  it('says why, without a retry', async () => {
    const { FormBoundary } = await import('@/templates/FormBoundary')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <Theme>
        <FormBoundary schema={{}} uiSchema={null} readonly={false} />
      </Theme>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('This form can’t be previewed: cannot draw this')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})
