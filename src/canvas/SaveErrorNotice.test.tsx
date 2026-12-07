import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { SaveErrorNotice, type SaveErrorNoticeProps } from '@/canvas/SaveErrorNotice'

function show(props: Partial<SaveErrorNoticeProps>) {
  const fns = { onCopy: vi.fn(() => Promise.resolve()), onDiscard: vi.fn(), onReplaceLayout: vi.fn() }
  const view = render(
    <Theme>
      <SaveErrorNotice saveError={null} reloadError={null} {...fns} {...props} />
    </Theme>,
  )
  return { fns, view }
}

describe('SaveErrorNotice', () => {
  it('shows nothing without an error', () => {
    const { view } = show({})
    expect(view.container.querySelector('[role="alert"]')).toBeNull()
  })

  it('offers copy and discard for a conflict, and says when copying failed', async () => {
    const user = userEvent.setup()
    const { fns } = show({
      saveError: { message: 'changed', replaceLayout: false, conflict: true },
      onCopy: vi.fn(() => Promise.reject(new Error('no clipboard'))),
    })
    await user.click(screen.getByRole('button', { name: 'Copy my workflow JSON' }))
    expect(await screen.findByText(/Couldn’t copy: no clipboard/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Discard my edits and reload from disk' }))
    expect(fns.onDiscard).toHaveBeenCalled()
  })

  it('says Copied after a copy', async () => {
    show({ saveError: { message: 'changed', replaceLayout: false, conflict: true } })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Copy my workflow JSON' }))
    expect(await screen.findByText('Copied.')).toBeInTheDocument()
  })

  it('offers to replace a layout file that is not a layout, and shows a reload error', async () => {
    const { fns } = show({
      saveError: { message: 'bad', replaceLayout: true, conflict: false },
      reloadError: 'Couldn’t reload: x',
    })
    expect(screen.queryByRole('button', { name: 'Copy my workflow JSON' })).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Replace the layout file and save' }))
    expect(fns.onReplaceLayout).toHaveBeenCalled()
    expect(screen.getByText('Couldn’t reload: x')).toBeInTheDocument()
  })
})
