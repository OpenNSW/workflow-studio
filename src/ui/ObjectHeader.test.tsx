import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { ObjectHeader } from '@/ui/ObjectHeader'

afterEach(() => {
  vi.restoreAllMocks()
})

const PATH = 'tnsw/npqs/6-2-review_docs/task_template.json'

function show(title: string) {
  return render(
    <Theme>
      <ObjectHeader kind="Task template" title={title} id="npqs-review-docs" path={PATH} />
    </Theme>,
  )
}

describe('ObjectHeader', () => {
  it('leads with the kind, makes the human title the heading and shows the id once', () => {
    show('[NPQS] Review Consignment Documents')
    expect(screen.getByText('Task template')).toBeInTheDocument()
    const heading = screen.getByRole('heading', { name: '[NPQS] Review Consignment Documents' })
    expect(heading.querySelector('code')).toBeNull()
    expect(screen.getAllByText('npqs-review-docs')).toHaveLength(1)
    expect(screen.getByText('npqs-review-docs').tagName).toBe('CODE')
  })

  it('keeps the path off screen, in the file button’s tooltip', () => {
    show('Title')
    expect(screen.queryByText(PATH)).toBeNull()
    expect(screen.getByRole('button', { name: `Copy path ${PATH}` })).toHaveAttribute('title', PATH)
  })

  it('makes an id with no title the heading, in monospace, and doesn’t repeat it', () => {
    show('npqs-review-docs')
    const heading = screen.getByRole('heading', { name: 'npqs-review-docs' })
    expect(heading.querySelector('.font-mono')).not.toBeNull()
    expect(screen.getAllByText('npqs-review-docs')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Copy id npqs-review-docs' })).toBeInTheDocument()
  })

  it('copies the id and the path', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    show('Title')
    await user.click(screen.getByRole('button', { name: 'Copy id npqs-review-docs' }))
    expect(writeText).toHaveBeenCalledWith('npqs-review-docs')
    await user.click(screen.getByRole('button', { name: `Copy path ${PATH}` }))
    expect(writeText).toHaveBeenLastCalledWith(PATH)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: `Copy path ${PATH}` })).toHaveAttribute('title', 'Copied'),
    )
  })

  it('says when the clipboard refuses', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    show('Title')
    await user.click(screen.getByRole('button', { name: 'Copy id npqs-review-docs' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Copy id npqs-review-docs' })).toHaveAttribute('title', 'Copy failed'),
    )
  })
})
