import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import type { JsonValue } from '@/domain/json/parse'
import { FieldLockContext } from '@/ui/fieldLock'
import { JsonField } from '@/templates/JsonField'

function show(locked = false) {
  const onChange = vi.fn()
  const onError = vi.fn()
  function Harness() {
    const [value, setValue] = useState<JsonValue>({ a: 1 })
    return (
      <Theme>
        <FieldLockContext.Provider value={locked}>
          <JsonField
            label="props"
            pointer="/p"
            value={value}
            onChange={(v) => {
              setValue(v)
              onChange(v)
            }}
            onError={onError}
            liveMs={300}
          />
        </FieldLockContext.Provider>
      </Theme>
    )
  }
  render(<Harness />)
  return { onChange, onError, box: screen.getByRole('textbox', { name: 'props' }) }
}

describe('JsonField with liveMs', () => {
  it('parses once typing pauses, without leaving the field', () => {
    vi.useFakeTimers()
    try {
      const { onChange, box } = show()
      fireEvent.change(box, { target: { value: '{"a": 2}' } })
      act(() => {
        vi.advanceTimersByTime(200)
      })
      expect(onChange).not.toHaveBeenCalled()
      fireEvent.change(box, { target: { value: '{"a": 3}' } })
      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(onChange).toHaveBeenCalledTimes(1)
      expect(onChange).toHaveBeenCalledWith({ a: 3 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('reports text that doesn’t parse, keeps it, and clears the error once it parses', () => {
    vi.useFakeTimers()
    try {
      const { onChange, onError, box } = show()
      fireEvent.change(box, { target: { value: '{"a": ' } })
      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(onChange).not.toHaveBeenCalled()
      expect(onError).toHaveBeenLastCalledWith(expect.objectContaining({ line: 1 }))
      expect(screen.getByText(/^line 1, column/)).toBeInTheDocument()
      expect(box).toHaveValue('{"a": ')
      fireEvent.change(box, { target: { value: '{"a": 4}' } })
      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(onError).toHaveBeenLastCalledWith(null)
      expect(onChange).toHaveBeenCalledWith({ a: 4 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('does nothing while nothing was typed, or when the field is locked', () => {
    vi.useFakeTimers()
    try {
      const { onChange, onError } = show(true)
      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(onChange).not.toHaveBeenCalled()
      expect(onError).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
