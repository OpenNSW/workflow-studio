import {
  createElement,
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from 'react'
import { Theme, Heading, Text, Flex } from '@radix-ui/themes'
import { browserSessionStorage, rememberSessionToken, takeSessionToken } from '@/client/sessionToken'
import { createStudioClient, type StudioClient, type OpenedWorkspace } from '@/client/studioClient'
import { ScreenErrorBoundary } from '@/workspace/ScreenErrorBoundary'
import type { WorkflowScreenProps } from '@/canvas/WorkflowScreen'
import type { OpenTarget } from '@/domain/drilldown'
import type { CanvasSelection } from '@/canvas/graph/selection'
import type { PanelTabId } from '@/ui/SidePanel'
import type { Workspace } from '@/domain/workspace'
import { createEditorSessions, EditorSessionsContext } from '@/app/editorSessions'
import { createTemplateDrafts, TemplateDraftsContext } from '@/app/templateDrafts'
import { formatStudioUrl, parseStudioUrl, stackToUrl, urlToStack, type StudioUrlState } from '@/app/studioUrl'
import {
  discardedBy,
  UnsavedGuardProvider,
  useUnsavedGuardState,
  ViewDepthContext,
  ViewKeyContext,
  type GuardRegistration,
} from '@/app/unsavedGuard'
import type { Crumb } from '@/workspace/Breadcrumbs'
import { DiscardChangesDialog } from '@/workspace/DiscardChangesDialog'
import type { CreatedWorkflow } from '@/workspace/NewWorkflowDialog'
import { SessionTokenPrompt } from '@/workspace/SessionTokenPrompt'
import { WorkspaceScreen } from '@/workspace/WorkspaceScreen'
import type { WorkspaceListState } from '@/workspace/workflowGroups'
import { readWorkspaceParam } from '@/workspace/initialPath'
import {
  backTo,
  breadcrumbTrail,
  openView,
  setViewState,
  tabAfterSelection,
  viewFor,
  viewKey,
  type StudioView,
  type ViewOrigin,
} from '@/workspace/viewStack'

function readToken(): string | null {
  return takeSessionToken(window.location, browserSessionStorage(), (url) => window.history.replaceState(null, '', url))
}

// The canvas and its libraries load when the first workflow opens, not with the workspace screen.
const loadWorkflowScreen = () => import('@/canvas/WorkflowScreen').then((m) => ({ default: m.WorkflowScreen }))

// A failed dynamic import stays rejected inside its lazy component, so each retry uses a new one.
const workflowScreens: ComponentType<WorkflowScreenProps>[] = []

function workflowScreenFor(attempt: number): ComponentType<WorkflowScreenProps> {
  workflowScreens[attempt] ??= lazy(loadWorkflowScreen)
  return workflowScreens[attempt]
}

const WORKSPACE_VIEW: StudioView = { screen: 'workspace' }

/** How the next stack is written to the address bar. */
type UrlMode = 'push' | 'replace' | 'none'

const EMPTY_LIST_STATE: WorkspaceListState = { query: '', taskGroupsOpen: new Set() }

type Reopened = { opened: OpenedWorkspace } | { error: string }

/** Opens the workspace an address names. */
async function reopen(target: StudioUrlState, client: StudioClient): Promise<Reopened> {
  try {
    return { opened: await client.open(target.workspace ?? '') }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}

/** A stack or workspace change waiting for the user to say whether to discard unsaved changes. */
interface PendingChange {
  discarded: GuardRegistration[]
  commit: () => void
}

/**
 * Without a `client`, the app takes the session token from the URL fragment (or session storage) and builds one; it
 * sends no request until the user opens or creates a workspace.
 */
export function App(props: { client?: StudioClient; initialPath?: string }) {
  return (
    <UnsavedGuardProvider>
      <AppBody {...props} />
    </UnsavedGuardProvider>
  )
}

function AppBody({ client, initialPath }: { client?: StudioClient; initialPath?: string }) {
  const [token, setToken] = useState<string | null>(() => (client ? null : readToken()))
  const [opened, setOpened] = useState<OpenedWorkspace | null>(null)
  const [stack, setStack] = useState<StudioView[]>([WORKSPACE_VIEW])
  const [attempt, setAttempt] = useState(0)
  // Focus moves into a canvas that opens from the keyboard or a crumb, not one that opens from the bundle list.
  const [focusOnOpen, setFocusOnOpen] = useState(false)
  const [pending, setPending] = useState<PendingChange | null>(null)
  const [listState, setListState] = useState(EMPTY_LIST_STATE)
  const guard = useUnsavedGuardState()
  // Editor sessions are keyed by path, so each opened workspace gets its own.
  const [sessions, setSessions] = useState(createEditorSessions)
  const [drafts, setDrafts] = useState(createTemplateDrafts)
  const built = useMemo(() => client ?? (token === null ? null : createStudioClient({ token })), [client, token])
  const path = initialPath ?? readWorkspaceParam(window.location.search)
  const depth = stack.length - 1
  const top = stack[depth] ?? WORKSPACE_VIEW

  // The address the page was loaded with. A reload with views in it opens its workspace and restores them.
  const [initialUrl] = useState(() => parseStudioUrl(window.location))
  const [restoring, setRestoring] = useState(initialUrl.entries.length > 0 && initialUrl.workspace !== null)
  const [restoreError, setRestoreError] = useState<string | null>(null)
  // How the next stack reaches the address bar, and whether the bar has been written at all.
  // `held`: the address bar was put back and the history holds one extra entry for it. `waiting`: a Back waits for a save
  // to end. `request`: the latest request to show an address.
  const backState = useRef({ held: false, waiting: false, request: 0 })
  const urlMode = useRef<UrlMode>('replace')
  const wroteUrl = useRef(false)
  // The state browser history events act on, as of the last render.
  const live = useRef({ stack, opened, built })
  useEffect(() => {
    live.current = { stack, opened, built }
  })

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!guard.hasDirty()) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [guard])

  function resetSessions(): void {
    setSessions(createEditorSessions())
    setDrafts(createTemplateDrafts())
  }

  function dropHash(): void {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  }

  /** Shows a reopened workspace and the stack its address names, or says why it couldn't be reopened. */
  function showReopened(target: StudioUrlState, result: Reopened): void {
    urlMode.current = 'none'
    if ('error' in result) {
      setRestoreError(`Couldn’t reopen ${target.workspace ?? ''}: ${result.error}`)
      dropHash()
      // The open screen, with the reason, matches the address; the workspace that was open is not kept under it.
      setOpened(null)
      setSessions(createEditorSessions())
      setListState(EMPTY_LIST_STATE)
      setStack([WORKSPACE_VIEW])
      return
    }
    setRestoreError(null)
    setOpened(result.opened)
    resetSessions()
    setListState(EMPTY_LIST_STATE)
    setStack(urlToStack(target, result.opened.workspace))
  }
  /** The latest request to show an address; a reopen that finishes after a newer request is ignored. */
  function openAddress(target: StudioUrlState, api: StudioClient, request: number): void {
    void reopen(target, api).then((result) => {
      if (request === backState.current.request) showReopened(target, result)
    })
  }

  const finishRestore = useEffectEvent((result: Reopened) => {
    showReopened(initialUrl, result)
    setRestoring(false)
  })
  useEffect(() => {
    if (!restoring || built === null) return
    let cancelled = false
    void reopen(initialUrl, built).then((result) => {
      if (!cancelled) finishRestore(result)
    })
    return () => {
      cancelled = true
    }
  }, [restoring, built, initialUrl])

  // The address bar follows the stack and the workspace's root, not what the workspace holds. Nothing is written before
  // the first restore ends.
  const root = opened?.root ?? null
  useEffect(() => {
    if (restoring) return
    if (root === null && !wroteUrl.current) return
    const next = formatStudioUrl(stackToUrl(stack, root), window.location.pathname)
    const here = `${window.location.pathname}${window.location.search}${window.location.hash}`
    const mode = urlMode.current
    urlMode.current = 'replace'
    if (next === here || mode === 'none') return
    wroteUrl.current = true
    if (mode === 'push') window.history.pushState(null, '', next)
    else window.history.replaceState(null, '', next)
  }, [stack, root, restoring])

  /** A navigation made here supersedes a Back that was waiting for a save, and any reopen still under way. */
  function supersede(): void {
    backState.current.waiting = false
    backState.current.held = false
    backState.current.request++
  }
  function commitStack(
    change: (stack: StudioView[]) => StudioView[],
    focus?: boolean,
    mode: UrlMode = 'replace',
  ): void {
    if (focus !== undefined) setFocusOnOpen(focus)
    if (mode === 'push') supersede()
    urlMode.current = mode
    setStack(change)
  }
  /** Runs `commit` now, or after the user agrees to throw away what `discarded` holds. */
  function guarded(discarded: GuardRegistration[], commit: () => void): void {
    if (discarded.length === 0) commit()
    else setPending({ discarded, commit })
  }
  function confirmDiscard(): void {
    if (pending === null) return
    guard.drop(pending.discarded.map((r) => r.key))
    for (const r of pending.discarded) r.onDiscard?.()
    pending.commit()
    setPending(null)
  }
  /**
   * Every change to the stack goes through here as a function of the current stack, so that two changes in one event
   * compose. The next stack is worked out from the rendered one, only to ask what it would discard. `focus` says whether
   * the canvas of the new view takes focus. A change that gets somewhere new adds a history entry.
   */
  function navigate(change: (stack: StudioView[]) => StudioView[], focus?: boolean): void {
    // A save in flight finishes first, so the view it belongs to isn't left while it can still fail.
    if (guard.busy()) {
      guard.afterBusy(() => navigate(change, focus))
      return
    }
    guarded(discardedBy(guard.registrations(), stack, change(stack), false), () => commitStack(change, focus, 'push'))
  }
  function changeOpened(next: OpenedWorkspace | null): void {
    if (guard.busy()) {
      guard.afterBusy(() => changeOpened(next))
      return
    }
    guarded(discardedBy(guard.registrations(), stack, [WORKSPACE_VIEW], true), () => {
      setOpened(next)
      resetSessions()
      setListState(EMPTY_LIST_STATE)
      setRestoreError(null)
      supersede()
      commitStack(() => [WORKSPACE_VIEW])
    })
  }

  // Browser Back and Forward. The address bar is put back to what is shown while the change is asked about or waits for
  // a save, so the bar and the view agree.
  const expectPop = useRef<StudioUrlState | null>(null)

  function shownUrl(): string {
    const { stack: shown, opened: open } = live.current
    return formatStudioUrl(stackToUrl(shown, open?.root ?? null), window.location.pathname)
  }
  function hold(): void {
    if (backState.current.held) return
    window.history.pushState(null, '', shownUrl())
    backState.current.held = true
  }
  /** Shows what the address names; the bar already agrees, or `history.back()` is about to make it. */
  function commitAddress(target: StudioUrlState): void {
    const { opened: open, built: api } = live.current
    const request = ++backState.current.request
    if (target.workspace !== (open?.root ?? null)) {
      if (target.workspace === null || api === null) {
        urlMode.current = 'none'
        setOpened(null)
        setStack([WORKSPACE_VIEW])
        return
      }
      openAddress(target, api, request)
      return
    }
    urlMode.current = 'none'
    setFocusOnOpen(false)
    setStack(open === null ? [WORKSPACE_VIEW] : urlToStack(target, open.workspace))
  }
  function proceed(target: StudioUrlState): void {
    if (backState.current.held) {
      expectPop.current = target
      backState.current.held = false
      window.history.back()
    } else {
      commitAddress(target)
    }
  }
  function decide(target: StudioUrlState): void {
    if (guard.busy()) {
      if (!backState.current.waiting) {
        hold()
        backState.current.waiting = true
      }
      guard.afterBusy(() => decide(target))
      return
    }
    backState.current.waiting = false
    const { stack: shown, opened: open } = live.current
    const sameWorkspace = target.workspace === (open?.root ?? null)
    const next = sameWorkspace && open !== null ? urlToStack(target, open.workspace) : [WORKSPACE_VIEW]
    const discarded = discardedBy(guard.registrations(), shown, next, !sameWorkspace)
    if (discarded.length === 0) {
      proceed(target)
      return
    }
    hold()
    setPending({ discarded, commit: () => proceed(target) })
  }
  const onPop = useRef(() => {})
  useEffect(() => {
    onPop.current = () => {
      if (expectPop.current !== null) {
        const target = expectPop.current
        expectPop.current = null
        commitAddress(target)
        return
      }
      // The browser has left the entry that was put back.
      backState.current.held = false
      decide(parseStudioUrl(window.location))
    }
  })
  useEffect(() => {
    const listener = () => onPop.current()
    window.addEventListener('popstate', listener)
    return () => window.removeEventListener('popstate', listener)
  }, [])

  function openTarget(target: OpenTarget, from: ViewOrigin | null): void {
    navigate((s) => openView(s, viewFor(target, from)), true)
  }
  function selectIn(selection: CanvasSelection): void {
    // A selection never leaves a view, so it needs no question.
    commitStack((s) => {
      const view = s[depth]
      return setViewState(s, depth, {
        selection,
        tab:
          view === undefined || view.screen === 'workspace' || view.screen === 'template'
            ? undefined
            : tabAfterSelection(view, selection),
      })
    })
  }
  function selectTab(tab: PanelTabId): void {
    commitStack((s) => setViewState(s, depth, { tab }))
  }
  function updateWorkspace(update: (current: Workspace) => Workspace): void {
    setOpened((o) => (o === null ? o : { ...o, workspace: update(o.workspace) }))
  }
  function created({ ref, merge }: CreatedWorkflow): void {
    updateWorkspace(merge)
    navigate((s) => openView(s, { screen: 'workflow', ref }), true)
  }
  const crumbs: Crumb[] = breadcrumbTrail(stack).map(({ label, depth: to }) => ({
    label,
    onActivate: to === null ? undefined : () => navigate((s) => backTo(s, to), true),
  }))

  return (
    <Theme appearance="inherit" accentColor="indigo" radius="medium">
      <EditorSessionsContext.Provider value={sessions}>
        <TemplateDraftsContext.Provider value={drafts}>
          {top.screen !== 'workspace' && opened ? (
            <ScreenErrorBoundary
              attempt={attempt}
              onRetry={() => setAttempt((n) => n + 1)}
              onBack={() => {
                setAttempt((n) => n + 1)
                navigate((s) => backTo(s, 0))
              }}
            >
              <Suspense
                fallback={
                  <div className="p-6">
                    <Text color="gray">Loading workflow…</Text>
                  </div>
                }
              >
                <ViewDepthContext.Provider value={depth}>
                  <ViewKeyContext.Provider value={viewKey(top)}>
                    {createElement(workflowScreenFor(attempt), {
                      key: `${depth}:${viewKey(top)}`,
                      opened,
                      view: top,
                      crumbs,
                      autoFocus: focusOnOpen,
                      onOpen: openTarget,
                      onSelectionChange: selectIn,
                      onTabChange: selectTab,
                      onWorkspaceChange: updateWorkspace,
                    })}
                  </ViewKeyContext.Provider>
                </ViewDepthContext.Provider>
              </Suspense>
            </ScreenErrorBoundary>
          ) : (
            <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-6 py-14">
              <Flex direction="column" gap="1">
                <Heading size="7">Workflow Studio</Heading>
                <Text color="gray">Visual editor for OpenNSW workflows.</Text>
              </Flex>
              {restoring && built ? (
                <Text color="gray">Opening workspace…</Text>
              ) : built ? (
                <WorkspaceScreen
                  client={built}
                  initialPath={path}
                  opened={opened}
                  onOpenedChange={changeOpened}
                  onSelect={(artifact) =>
                    navigate((s) => openView(s, { screen: 'workflow', ref: artifact.ref }), false)
                  }
                  onCreated={created}
                  listState={listState}
                  onListStateChange={setListState}
                  notice={restoreError}
                />
              ) : (
                <SessionTokenPrompt
                  onSubmit={(value) => {
                    rememberSessionToken(value, browserSessionStorage())
                    setToken(value)
                  }}
                />
              )}
            </main>
          )}
        </TemplateDraftsContext.Provider>
      </EditorSessionsContext.Provider>
      {pending !== null && (
        <DiscardChangesDialog
          messages={pending.discarded.map((r) => r.message)}
          onKeep={() => setPending(null)}
          onDiscard={confirmDiscard}
        />
      )}
    </Theme>
  )
}
