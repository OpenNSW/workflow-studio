import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { DiscardChangesDialog } from '@/workspace/DiscardChangesDialog'

function show() {
  const onKeep = vi.fn()
  const onDiscard = vi.fn()
  render(
    <Theme>
      <DiscardChangesDialog
        messages={['Unsaved changes to workflow a', 'Unsaved changes to workflow b']}
        onKeep={onKeep}
        onDiscard={onDiscard}
      />
    </Theme>,
  )
  return { onKeep, onDiscard }
}

describe('DiscardChangesDialog', () => {
  it('lists what would be thrown away', () => {
    show()
    const dialog = screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' })
    expect(dialog).toHaveTextContent('workflow a')
    expect(dialog).toHaveTextContent('workflow b')
  })

  it('keeps on Keep editing and on Escape, and discards only on Discard changes', async () => {
    const user = userEvent.setup()
    const { onKeep, onDiscard } = show()
    await user.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(onKeep).toHaveBeenCalledTimes(1)
    await user.keyboard('{Escape}')
    expect(onKeep).toHaveBeenCalledTimes(2)
    expect(onDiscard).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(onDiscard).toHaveBeenCalledTimes(1)
  })
})
