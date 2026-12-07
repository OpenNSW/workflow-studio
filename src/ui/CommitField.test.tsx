import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { CommitField, type Refusal } from '@/ui/CommitField'
import { FieldCommitContext } from '@/ui/fieldCommitContext'

const refusal = { code: 'empty_id' as const, field: 'id' as const, message: 'Node id can’t be empty' }

function show(
  onCommit: (text: string) => Refusal | null = vi.fn(() => null),
  value = 'one',
  extra: { caption?: string } = {},
) {
  return render(
    <Theme>
      <CommitField label="Name" value={value} onCommit={onCommit} {...extra} />
    </Theme>,
  )
}

describe('CommitField', () => {
  it('commits a changed draft on Enter and on blur, and nothing for an unchanged one', async () => {
    const onCommit = vi.fn(() => null)
    const user = userEvent.setup()
    show(onCommit)
    const field = screen.getByLabelText('Name')
    await user.type(field, 'x{Enter}')
    expect(onCommit).toHaveBeenLastCalledWith('onex')
    await user.type(field, 'y')
    await user.tab()
    expect(onCommit).toHaveBeenLastCalledWith('onexy')
  })

  it('commits nothing for a draft that was not changed', async () => {
    const onCommit = vi.fn(() => null)
    const user = userEvent.setup()
    show(onCommit)
    await user.click(screen.getByLabelText('Name'))
    await user.tab()
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('reverts the draft on Escape without committing', async () => {
    const onCommit = vi.fn(() => null)
    const user = userEvent.setup()
    show(onCommit)
    const field = screen.getByLabelText<HTMLInputElement>('Name')
    await user.type(field, 'x{Escape}')
    expect(field.value).toBe('one')
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('keeps a refused draft, flags it and describes it by the message', async () => {
    const user = userEvent.setup()
    show(vi.fn(() => refusal))
    const field = screen.getByLabelText<HTMLInputElement>('Name')
    await user.clear(field)
    await user.type(field, '{Enter}')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveAccessibleDescription(refusal.message)
    expect(field.value).toBe('')
  })

  it('resets its draft when the value changes', () => {
    const { rerender } = show(
      vi.fn(() => null),
      'one',
    )
    rerender(
      <Theme>
        <CommitField label="Name" value="two" onCommit={() => null} />
      </Theme>,
    )
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('two')
  })

  it('registers its commit while a changed draft is focused, so save can run it', async () => {
    const onCommit = vi.fn(() => null)
    const register = vi.fn()
    const user = userEvent.setup()
    render(
      <Theme>
        <FieldCommitContext.Provider value={{ register }}>
          <CommitField label="Name" value="one" onCommit={onCommit} />
        </FieldCommitContext.Provider>
      </Theme>,
    )
    await user.type(screen.getByLabelText('Name'), 'x')
    const run = register.mock.calls.at(-1)?.[0] as () => void
    run()
    expect(onCommit).toHaveBeenCalledWith('onex')
  })

  it('passes data attributes to the input', () => {
    render(
      <Theme>
        <CommitField label="Name" value="a" onCommit={() => null} inputProps={{ 'data-problem-target': '/name' }} />
      </Theme>,
    )
    expect(screen.getByLabelText('Name')).toHaveAttribute('data-problem-target', '/name')
  })

  it('tells a registered commit whether its draft was already refused, and hands back the refusal', async () => {
    const register = vi.fn()
    const user = userEvent.setup()
    render(
      <Theme>
        <FieldCommitContext.Provider value={{ register }}>
          <CommitField label="Name" value="one" onCommit={() => ({ message: 'no' })} />
        </FieldCommitContext.Provider>
      </Theme>,
    )
    await user.type(screen.getByLabelText('Name'), 'x')
    expect(register.mock.calls.at(-1)?.[1]).toBe(false)
    const run = register.mock.calls.at(-1)?.[0] as () => { message: string } | null
    let refused: { message: string } | null = null
    act(() => {
      refused = run()
    })
    expect(refused).toEqual({ message: 'no' })
    expect(register.mock.calls.at(-1)?.[1]).toBe(true)
  })

  it('names its field by aria-label when the label is hidden, and shows a caption', () => {
    render(
      <Theme>
        <CommitField hideLabel label="Row 1 key" value="k" onCommit={() => null} />
        <CommitField label="Node id" caption="id" value="a" onCommit={() => null} />
      </Theme>,
    )
    expect(screen.getByLabelText('Row 1 key')).toBeInTheDocument()
    expect(screen.getByText('id')).toBeInTheDocument()
  })
})

describe('CommitField required', () => {
  it('marks the input aria-required only when asked', () => {
    const { unmount } = render(
      <Theme>
        <CommitField label="Name" value="one" onCommit={() => null} required />
      </Theme>,
    )
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-required', 'true')
    unmount()
    show()
    expect(screen.getByLabelText('Name')).not.toHaveAttribute('aria-required')
  })
})
