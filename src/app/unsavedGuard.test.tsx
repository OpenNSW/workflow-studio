import { describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import {
  UnsavedGuardProvider,
  ViewDepthContext,
  ViewKeyContext,
  useUnsavedGuard,
  useUnsavedGuardState,
} from '@/app/unsavedGuard'

function setup(props: { dirty: boolean; survivesPush?: boolean; sessionKey?: string }) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <UnsavedGuardProvider>
      <ViewDepthContext.Provider value={2}>
        <ViewKeyContext.Provider value="workflow:x">{children}</ViewKeyContext.Provider>
      </ViewDepthContext.Provider>
    </UnsavedGuardProvider>
  )
  return renderHook(
    (p: typeof props) => {
      useUnsavedGuard(p.dirty, 'Unsaved', { survivesPush: p.survivesPush, sessionKey: p.sessionKey })
      return useUnsavedGuardState()
    },
    { wrapper, initialProps: props },
  )
}

describe('useUnsavedGuard', () => {
  it('registers the view as a holder under depth and view key, and drops a view that survives nothing on unmount', () => {
    const hook = setup({ dirty: true })
    expect(hook.result.current.registrations()).toEqual([
      {
        key: '2:workflow:x',
        dirty: true,
        message: 'Unsaved',
        survivesPush: false,
        holders: [{ depth: 2, viewKey: 'workflow:x' }],
      },
    ])
    expect(hook.result.current.hasDirty()).toBe(true)
    const guard = hook.result.current
    hook.unmount()
    expect(guard.registrations()).toEqual([])
  })

  it('keeps a dirty survivesPush registration after unmount, and drops a clean one', () => {
    const dirty = setup({ dirty: true, survivesPush: true, sessionKey: 'p' })
    const guard = dirty.result.current
    dirty.unmount()
    expect(guard.registrations().map((r) => r.key)).toEqual(['p'])
    const clean = setup({ dirty: false, survivesPush: true, sessionKey: 'p' })
    const g2 = clean.result.current
    clean.unmount()
    expect(g2.registrations()).toEqual([])
  })

  it('updates the dirty flag and lets the guard drop keys', () => {
    const hook = setup({ dirty: true, sessionKey: 'p' })
    hook.rerender({ dirty: false, sessionKey: 'p' })
    expect(hook.result.current.hasDirty()).toBe(false)
    hook.result.current.drop(['p'])
    expect(hook.result.current.registrations()).toEqual([])
  })
})
