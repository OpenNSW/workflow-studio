import { createContext, createElement, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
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
  /** Called when the user agrees to throw the registration's changes away. */
  onDiscard?: () => void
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
  /** Marks a registration's view as busy (a save is under way) or idle. */
  setBusy(key: string, busy: boolean): void
  busy(): boolean
  /** Resolves once nothing is busy; at once when nothing is. */
  whenIdle(): Promise<void>
  /** Runs `run` once nothing is busy. Only the latest request is kept, so two clicks or two Enters act once. */
  afterBusy(run: () => void): void
  upsert(registration: Omit<GuardRegistration, 'holders'>, holder: GuardRegistration['holders'][number]): void
  release(key: string, keepIfDirty: boolean): void
}

function createGuard(): GuardApi {
  const map = new Map<string, GuardRegistration>()
  const busy = new Set<string>()
  let waiting: (() => void)[] = []
  let latest: (() => void) | null = null
  return {
    setBusy: (key, on) => {
      if (on) busy.add(key)
      else busy.delete(key)
      if (busy.size === 0) {
        const done = waiting
        waiting = []
        done.forEach((resolve) => resolve())
      }
    },
    busy: () => busy.size > 0,
    afterBusy: (run) => {
      latest = run
      void (busy.size === 0 ? Promise.resolve() : new Promise<void>((resolve) => waiting.push(resolve))).then(() => {
        const next = latest
        latest = null
        next?.()
      })
    },
    whenIdle: () =>
      busy.size === 0
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            waiting.push(resolve)
          }),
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
export function useUnsavedGuardState(): Pick<
  GuardApi,
  'registrations' | 'hasDirty' | 'drop' | 'setBusy' | 'busy' | 'whenIdle' | 'afterBusy'
> {
  return useContext(GuardContext)
}

/**
 * Registers this view's dirty state, adding the current stack entry as a holder.
 * `survivesPush`: the registration stays after the view unmounts, while it is dirty.
 * `sessionKey`: several views share one registration (the workflow editor passes its path).
 * `onDiscard`: called when the user agrees to throw the changes away, so the view's state can be dropped.
 */
export function useUnsavedGuard(
  dirty: boolean,
  message: string,
  options: { survivesPush?: boolean; sessionKey?: string; onDiscard?: () => void } = {},
): void {
  const guard = useContext(GuardContext)
  const depth = useContext(ViewDepthContext)
  const entryKey = useContext(ViewKeyContext)
  const key = options.sessionKey ?? `${depth}:${entryKey}`
  const survivesPush = options.survivesPush ?? false
  const discard = useRef(options.onDiscard)
  useEffect(() => {
    discard.current = options.onDiscard
  })
  useEffect(() => {
    guard.upsert(
      { key, dirty, message, survivesPush, onDiscard: () => discard.current?.() },
      { depth, viewKey: entryKey },
    )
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
