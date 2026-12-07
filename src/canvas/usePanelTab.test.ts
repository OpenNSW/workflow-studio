import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { usePanelTab } from '@/canvas/usePanelTab'

describe('usePanelTab', () => {
  it('keeps its own tab, starting at the initial one, without a caller', () => {
    const { result } = renderHook(() => usePanelTab(undefined, undefined, 'task'))
    expect(result.current[0]).toBe('task')
    act(() => result.current[1]('add'))
    expect(result.current[0]).toBe('add')
  })

  it('shows the caller’s tab, or the initial one when it has none yet, and reports changes to the caller', () => {
    const onChange = vi.fn()
    const { result, rerender } = renderHook(({ given }) => usePanelTab(given, onChange, 'selection'), {
      initialProps: { given: undefined as 'add' | undefined },
    })
    expect(result.current[0]).toBe('selection')
    rerender({ given: 'add' })
    expect(result.current[0]).toBe('add')
    act(() => result.current[1]('task'))
    expect(onChange).toHaveBeenCalledWith('task')
    expect(result.current[0]).toBe('add')
  })
})
