import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { JsonParseError, JsonValue } from '@/domain/json/parse'
import { FieldCommitContext, type FieldCommitApi, type Refusal } from '@/ui/fieldCommitContext'
import { JsonField } from '@/templates/JsonField'

function show(initial: JsonValue | undefined, onChange = vi.fn(), onError = vi.fn()) {
  function Harness() {
    const [value, setValue] = useState(initial)
    return (
      <Theme>
        <JsonField
          label="props"
          pointer="/p"
          value={value}
          onChange={(v) => {
            setValue(v)
            onChange(v)
          }}
          onError={onError}
        />
      </Theme>
    )
  }
  render(<Harness />)
  return { onChange, onError, user: userEvent.setup() }
}

async function type(user: ReturnType<typeof userEvent.setup>, text: string) {
  const box = screen.getByRole('textbox', { name: 'props' })
  await user.clear(box)
  box.focus()
  await user.paste(text)
  await user.tab()
}

describe('JsonField', () => {
  it('shows the value as indented JSON', () => {
    show({ a: [1] })
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'props' }).value).toBe(
      JSON.stringify({ a: [1] }, null, 2),
    )
  })

  it('passes a value that parses on blur and clears the error', async () => {
    const { user, onChange, onError } = show({ a: 1 })
    await type(user, '{"a": 2}')
    expect(onChange).toHaveBeenCalledWith({ a: 2 })
    expect(onError).toHaveBeenLastCalledWith(null)
  })

  it('reports text that does not parse with its line and column, and keeps the text', async () => {
    const { user, onChange, onError } = show({ a: 1 })
    await type(user, '{\n  "a": ')
    expect(onChange).not.toHaveBeenCalled()
    const error = onError.mock.calls.at(-1)?.[0] as JsonParseError
    expect(error.line).toBe(2)
    expect(screen.getByText(new RegExp(`line ${error.line}, column ${error.column}`))).toBeInTheDocument()
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'props' }).value).toBe('{\n  "a": ')
  })

  it('does not call onChange for text equal to the value', async () => {
    const { user, onChange } = show({ a: 1 })
    await type(user, '{ "a":1 }')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('takes blank text for an absent value as no change, and parses text typed into it', async () => {
    const { user, onChange, onError } = show(undefined)
    const box = screen.getByRole('textbox', { name: 'props' })
    box.focus()
    await user.tab()
    expect(onChange).not.toHaveBeenCalled()
    expect(onError).toHaveBeenLastCalledWith(null)
    await type(user, '[1]')
    expect(onChange).toHaveBeenCalledWith([1])
  })
})

describe('JsonField and the editor’s save', () => {
  function showWithContext(initial: JsonValue | undefined) {
    let commit: (() => Refusal | null) | null = null
    const api: FieldCommitApi = { register: (fn) => (commit = fn) }
    const onChange = vi.fn()
    const onError = vi.fn()
    const view = render(
      <Theme>
        <FieldCommitContext.Provider value={api}>
          <JsonField label="props" pointer="/p" value={initial} onChange={onChange} onError={onError} />
        </FieldCommitContext.Provider>
      </Theme>,
    )
    return { onChange, onError, user: userEvent.setup(), commit: () => commit, view }
  }

  it('registers a commit while it holds text it has not committed, and commits it', async () => {
    const { user, commit, onChange } = showWithContext({ a: 1 })
    expect(commit()).toBeNull()
    const box = screen.getByRole('textbox', { name: 'props' })
    await user.clear(box)
    await user.click(box)
    await user.paste('{"a": 2}')
    expect(onChange).not.toHaveBeenCalled()
    expect(commit()?.()).toBeNull()
    expect(onChange).toHaveBeenCalledWith({ a: 2 })
  })

  it('refuses with the line and column when the pending text does not parse', async () => {
    const { user, commit, onChange, onError } = showWithContext({ a: 1 })
    const box = screen.getByRole('textbox', { name: 'props' })
    await user.clear(box)
    await user.click(box)
    await user.paste('{"a": ')
    expect(commit()?.()?.message).toMatch(/^\/p: line 1, column \d+: /)
    expect(onChange).not.toHaveBeenCalled()
    expect(onError).toHaveBeenLastCalledWith(expect.objectContaining({ line: 1 }))
  })

  it('clears its error when it unmounts', async () => {
    const { user, view, onError } = showWithContext({ a: 1 })
    const box = screen.getByRole('textbox', { name: 'props' })
    await user.clear(box)
    await user.click(box)
    await user.paste('{')
    await user.tab()
    view.unmount()
    expect(onError).toHaveBeenLastCalledWith(null)
  })
})
