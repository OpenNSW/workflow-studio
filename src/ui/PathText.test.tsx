import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { PathText } from '@/ui/PathText'

afterEach(() => {
  vi.restoreAllMocks()
})

const show = (props: Partial<Parameters<typeof PathText>[0]> = {}) =>
  render(
    <Theme>
      <PathText path="tnsw/npqs/workflow.json" {...props} />
    </Theme>,
  )

describe('PathText', () => {
  it('shows the path as one text node with the path as its tooltip', () => {
    show()
    const el = screen.getByText('tnsw/npqs/workflow.json')
    expect(el.closest('[title]')).toHaveAttribute('title', 'tnsw/npqs/workflow.json')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('copies the path and says so', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    show({ copy: true })
    await user.click(screen.getByRole('button', { name: 'Copy path' }))
    expect(writeText).toHaveBeenCalledWith('tnsw/npqs/workflow.json')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copy path' })).toHaveAttribute('title', 'Copied'))
  })

  it('says the copy failed when the clipboard refuses', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    show({ copy: true })
    await user.click(screen.getByRole('button', { name: 'Copy path' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Copy path' })).toHaveAttribute('title', 'Copy failed'),
    )
  })
})
