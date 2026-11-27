import type { Change, WorkspaceStore } from '@/domain/storage'

/**
 * Wraps a store by spreading it, so every store method passes through, with `overrides` replacing some of them.
 * Every applyChange call is recorded in `calls` (a deep copy, taken before the call), including calls that throw.
 */
export function spyStore<S extends WorkspaceStore>(
  inner: S,
  overrides: Partial<WorkspaceStore> = {},
): { store: S; calls: Change[] } {
  const calls: Change[] = []
  const store: S = {
    ...inner,
    ...overrides,
    applyChange: (change: Change) => {
      calls.push(structuredClone(change))
      return overrides.applyChange ? overrides.applyChange(change) : inner.applyChange(change)
    },
  }
  return { store, calls }
}
