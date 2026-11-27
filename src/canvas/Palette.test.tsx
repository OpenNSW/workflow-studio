import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { NODE_PALETTE } from '@/domain/workflowEdit/palette'
import { Palette } from '@/canvas/Palette'
import { PALETTE_MIME } from '@/canvas/WorkflowCanvas'

describe('Palette', () => {
  const groups = [{ key: 'nodes', title: 'Node types', entries: [...NODE_PALETTE] }]

  it('lists each group with an Add button per entry, which adds it', async () => {
    const onAdd = vi.fn()
    render(
      <Theme>
        <Palette groups={groups} onAdd={onAdd} />
      </Theme>,
    )
    const group = within(screen.getByRole('region', { name: 'Palette' })).getByRole('group', { name: 'Node types' })
    expect(within(group).getAllByRole('button')).toHaveLength(5)
    await userEvent.setup().click(within(group).getByRole('button', { name: 'Add TASK' }))
    expect(onAdd).toHaveBeenCalledWith(NODE_PALETTE[2])
  })

  it('carries the entry key as drag data', () => {
    render(
      <Theme>
        <Palette groups={groups} onAdd={() => {}} />
      </Theme>,
    )
    const setData = vi.fn()
    fireEvent.dragStart(screen.getByRole('button', { name: 'Add END' }), { dataTransfer: { setData } })
    expect(setData).toHaveBeenCalledWith(PALETTE_MIME, NODE_PALETTE[1].key)
  })
})
