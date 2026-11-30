import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { JsonValue } from '@/domain/json/parse'
import { StringListField } from '@/templates/StringListField'

function show(value: JsonValue[]) {
  const onChange = vi.fn()
  render(
    <Theme>
      <StringListField label="roles" value={value} onChange={onChange} />
    </Theme>,
  )
  return { onChange, user: userEvent.setup(), group: screen.getByRole('group', { name: 'roles' }) }
}

describe('StringListField', () => {
  it('names the group and each item, one-based', () => {
    const { group } = show(['a', 'b'])
    expect(within(group).getByLabelText<HTMLInputElement>('roles 1').value).toBe('a')
    expect(within(group).getByLabelText<HTMLInputElement>('roles 2').value).toBe('b')
  })

  it('says "none" for an empty list', () => {
    const { group } = show([])
    expect(within(group).getByText('none')).toBeInTheDocument()
  })

  it('adds an empty item, removes an item and moves an item', async () => {
    const { group, user, onChange } = show(['a', 'b'])
    await user.click(within(group).getByRole('button', { name: 'Add to roles' }))
    expect(onChange).toHaveBeenLastCalledWith(['a', 'b', ''])
    await user.click(within(group).getByRole('button', { name: 'Remove roles 1' }))
    expect(onChange).toHaveBeenLastCalledWith(['b'])
    await user.click(within(group).getByRole('button', { name: 'Move roles 1 down' }))
    expect(onChange).toHaveBeenLastCalledWith(['b', 'a'])
    await user.click(within(group).getByRole('button', { name: 'Move roles 2 up' }))
    expect(onChange).toHaveBeenLastCalledWith(['b', 'a'])
  })

  it('disables the move that has nowhere to go', () => {
    const { group } = show(['a', 'b'])
    expect(within(group).getByRole('button', { name: 'Move roles 1 up' })).toBeDisabled()
    expect(within(group).getByRole('button', { name: 'Move roles 2 down' })).toBeDisabled()
  })

  it('commits an edited item as the whole list', async () => {
    const { group, user, onChange } = show(['a', 'b'])
    const item = within(group).getByLabelText('roles 2')
    await user.clear(item)
    await user.type(item, 'z{Enter}')
    expect(onChange).toHaveBeenLastCalledWith(['a', 'z'])
  })

  it('shows an item that is not a string as its JSON', () => {
    const { group } = show([3, null])
    expect(within(group).getByLabelText<HTMLInputElement>('roles 1').value).toBe('3')
    expect(within(group).getByLabelText<HTMLInputElement>('roles 2').value).toBe('null')
  })

  it('keeps an item that is not a string as it was when another item is edited, moved or removed', async () => {
    const { group, user, onChange } = show(['a', null, 3])
    const first = within(group).getByLabelText('roles 1')
    await user.clear(first)
    await user.type(first, 'z{Enter}')
    expect(onChange).toHaveBeenLastCalledWith(['z', null, 3])
    await user.click(within(group).getByRole('button', { name: 'Move roles 1 down' }))
    expect(onChange).toHaveBeenLastCalledWith([null, 'a', 3])
    await user.click(within(group).getByRole('button', { name: 'Remove roles 1' }))
    expect(onChange).toHaveBeenLastCalledWith([null, 3])
  })

  it('leaves out the move buttons when asked', () => {
    const onChange = vi.fn()
    render(
      <Theme>
        <StringListField label="actions" value={['a', 'b']} onChange={onChange} movable={false} />
      </Theme>,
    )
    expect(screen.queryByRole('button', { name: /^Move / })).toBeNull()
    expect(screen.getByRole('button', { name: 'Remove actions 1' })).toBeInTheDocument()
  })
})
