import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SessionTokenPrompt } from '@/workspace/SessionTokenPrompt'

describe('SessionTokenPrompt', () => {
  it('tells the user to open the printed link and submits the trimmed token', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SessionTokenPrompt onSubmit={onSubmit} />)
    expect(screen.getByText(/Open the link printed in the terminal/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Session token'), '  abc123  ')
    await user.click(screen.getByRole('button', { name: 'Use token' }))
    expect(onSubmit).toHaveBeenCalledWith('abc123')
  })

  it('keeps the button disabled while the field is blank', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<SessionTokenPrompt onSubmit={onSubmit} />)
    const button = screen.getByRole('button', { name: 'Use token' })
    expect(button).toBeDisabled()
    await user.type(screen.getByLabelText('Session token'), '   ')
    expect(button).toBeDisabled()
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
