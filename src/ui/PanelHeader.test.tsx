import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { PanelHeader, type PanelHeaderProps } from '@/ui/PanelHeader'

afterEach(() => {
  vi.restoreAllMocks()
})

function show(props: Partial<PanelHeaderProps> = {}) {
  return render(
    <Theme>
      <PanelHeader kind="Node" title="Perform Lab Test" {...props} />
    </Theme>,
  )
}

describe('PanelHeader', () => {
  it('shows what the panel holds and its title as a heading, with the full title on hover', () => {
    show()
    expect(screen.getByText('Node')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Perform Lab Test' })).toHaveAttribute('title', 'Perform Lab Test')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('has a primary action named as given, and a close button, that call back', async () => {
    const onClick = vi.fn()
    const onClose = vi.fn()
    show({ primary: { label: 'Open task ›', accessibleName: 'Open task npqs-lab-testing', onClick }, onClose })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Open task npqs-lab-testing' }))
    expect(onClick).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('shows the id and copies it', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    show({ id: 'n2_1_lab_testing' })
    expect(screen.getByText('n2_1_lab_testing')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy id n2_1_lab_testing' }))
    expect(writeText).toHaveBeenCalledWith('n2_1_lab_testing')
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Copy id n2_1_lab_testing' })).toHaveAttribute('title', 'Copied'),
    )
  })

  it('says the copy failed when the clipboard refuses', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    show({ id: 'x' })
    await user.click(screen.getByRole('button', { name: 'Copy id x' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Copy id x' })).toHaveAttribute('title', 'Copy failed'),
    )
  })
})
