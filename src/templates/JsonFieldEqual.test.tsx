import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { JsonField } from '@/templates/JsonField'

function field(value: unknown, onChange = vi.fn(), onError = vi.fn()) {
  const ui = (v: unknown) => (
    <Theme>
      <JsonField label="Other" pointer="/other" value={v as never} onChange={onChange} onError={onError} />
    </Theme>
  )
  const view = render(ui(value))
  return { ...view, again: (v: unknown) => view.rerender(ui(v)), onChange, onError }
}

describe('JsonField (equal values)', () => {
  it('commits a value that parses when the field loses focus, and reports one that does not', async () => {
    const user = userEvent.setup()
    const { onChange, onError } = field({ a: 1 })
    const box = screen.getByRole('textbox', { name: 'Other' })
    await user.clear(box)
    box.focus()
    await user.paste('{"a": 2}')
    await user.tab()
    expect(onChange).toHaveBeenCalledWith({ a: 2 })
    await user.clear(box)
    box.focus()
    await user.paste('{')
    await user.tab()
    expect(onError).toHaveBeenLastCalledWith(expect.objectContaining({ line: 1 }))
  })

  it('keeps what is being typed when the parent renders again with an equal value', async () => {
    const user = userEvent.setup()
    const { again } = field({ a: 1 })
    const box = screen.getByRole('textbox', { name: 'Other' })
    await user.clear(box)
    await user.type(box, 'draft')
    again({ a: 1 })
    expect(box).toHaveValue('draft')
  })

  it('takes a value that really changed', () => {
    const { again } = field({ a: 1 })
    again({ a: 2 })
    expect(screen.getByRole('textbox', { name: 'Other' }).textContent).toContain('"a": 2')
  })
})
