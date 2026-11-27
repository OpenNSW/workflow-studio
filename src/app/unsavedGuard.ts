import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react'
import { viewKey, type StudioView } from '@/workspace/viewStack'

export { viewKey }

/** The depth of the stack entry being rendered; the app wraps each rendered entry. */
export const ViewDepthContext = createContext(0)

/** The `viewKey` of the stack entry being rendered. */
export const ViewKeyContext = createContext('workspace')

export interface GuardRegistration {
  /** `sessionKey` when given, else `<depth>:<viewKey>`. */
  key: string
  dirty: boolean
  message: string
  /** The state is kept while views are pushed above it, so the registration stays after its view unmounts. */
  survivesPush: boolean
  /** Every stack entry that showed this registration. */
  holders: { depth: number; viewKey: string }[]
}

/**
 * The dirty registrations a change of the stack from `from` to `to` would throw away.
 * - A change of the opened workspace throws away every one.
 * - A holder survives while `to` has an entry at its depth with its view key; a registration with no surviving holder
 *   is thrown away.
 * - On a push, a registration that doesn't survive pushes and is held by the old top is thrown away as well.
 */
export function discardedBy(
  registrations: readonly GuardRegistration[],
  from: readonly StudioView[],
  to: readonly StudioView[],
  openedChanged: boolean,
): GuardRegistration[] {
  const isPush = to.length > from.length && from.every((view, i) => viewKey(to[i]) === viewKey(view))
  const oldTop = from.length - 1
  return registrations.filter((r) => {
    if (!r.dirty) return false
    if (openedChanged) return true
    const surviving = r.holders.some((h) => to[h.depth] !== undefined && viewKey(to[h.depth]) === h.viewKey)
    if (!surviving) return true
    return isPush && !r.survivesPush && r.holders.some((h) => h.depth === oldTop)
  })
}

interface GuardApi {
  registrations(): GuardRegistration[]
  hasDirty(): boolean
  drop(keys: readonly string[]): void
  upsert(registration: Omit<GuardRegistration, 'holders'>, holder: GuardRegistration['holders'][number]): void
  release(key: string, keepIfDirty: boolean): void
}

function createGuard(): GuardApi {
  const map = new Map<string, GuardRegistration>()
  return {
    registrations: () => [...map.values()],
    hasDirty: () => [...map.values()].some((r) => r.dirty),
    drop: (keys) => {
      for (const key of keys) map.delete(key)
    },
    upsert: (registration, holder) => {
      const holders = map.get(registration.key)?.holders ?? []
      const known = holders.some((h) => h.depth === holder.depth && h.viewKey === holder.viewKey)
      map.set(registration.key, { ...registration, holders: known ? holders : [...holders, holder] })
    },
    release: (key, keepIfDirty) => {
      const current = map.get(key)
      if (current !== undefined && !(keepIfDirty && current.dirty)) map.delete(key)
    },
  }
}

const GuardContext = createContext<GuardApi>(createGuard())

/** The registrations to ask `discardedBy` about, and the means to drop the ones a change discarded. */
export function useUnsavedGuardState(): Pick<GuardApi, 'registrations' | 'hasDirty' | 'drop'> {
  return useContext(GuardContext)
}

/**
 * Registers this view's dirty state, adding the current stack entry as a holder.
 * `survivesPush`: the registration stays after the view unmounts, while it is dirty.
 * `sessionKey`: several views share one registration (the workflow editor passes its path).
 */
export function useUnsavedGuard(
  dirty: boolean,
  message: string,
  options: { survivesPush?: boolean; sessionKey?: string } = {},
): void {
  const guard = useContext(GuardContext)
  const depth = useContext(ViewDepthContext)
  const entryKey = useContext(ViewKeyContext)
  const key = options.sessionKey ?? `${depth}:${entryKey}`
  const survivesPush = options.survivesPush ?? false
  useEffect(() => {
    guard.upsert({ key, dirty, message, survivesPush }, { depth, viewKey: entryKey })
  }, [guard, key, dirty, message, survivesPush, depth, entryKey])
  useEffect(
    () => () => {
      guard.release(key, survivesPush)
    },
    [guard, key, survivesPush],
  )
}

export function UnsavedGuardProvider({ children }: { children: ReactNode }) {
  const [guard] = useState(createGuard)
  return createElement(GuardContext.Provider, { value: guard }, children)
}
