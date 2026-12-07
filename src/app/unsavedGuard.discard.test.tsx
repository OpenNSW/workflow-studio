import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import {
  UnsavedGuardProvider,
  ViewDepthContext,
  ViewKeyContext,
  useUnsavedGuard,
  useUnsavedGuardState,
} from '@/app/unsavedGuard'

function setup(onDiscard: () => void) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <UnsavedGuardProvider>
      <ViewDepthContext.Provider value={1}>
        <ViewKeyContext.Provider value="workflow:x">{children}</ViewKeyContext.Provider>
      </ViewDepthContext.Provider>
    </UnsavedGuardProvider>
  )
  return renderHook(
    (props: { onDiscard: () => void }) => {
      useUnsavedGuard(true, 'Unsaved', { sessionKey: 'p', onDiscard: props.onDiscard })
      return useUnsavedGuardState()
    },
    { wrapper, initialProps: { onDiscard } },
  )
}

describe('useUnsavedGuard onDiscard', () => {
  it('registers a callback that runs the latest onDiscard the view passed', () => {
    const first = vi.fn()
    const second = vi.fn()
    const hook = setup(first)
    hook.rerender({ onDiscard: second })
    const [registration] = hook.result.current.registrations()
    registration.onDiscard?.()
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
  })

  it('is harmless to call when the view gave none', () => {
    const wrapper = ({ children }: { children: ReactNode }) => <UnsavedGuardProvider>{children}</UnsavedGuardProvider>
    const hook = renderHook(
      () => {
        useUnsavedGuard(true, 'Unsaved')
        return useUnsavedGuardState()
      },
      { wrapper },
    )
    expect(() => hook.result.current.registrations()[0].onDiscard?.()).not.toThrow()
  })
})
