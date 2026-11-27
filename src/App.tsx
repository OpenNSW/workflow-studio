import { createElement, lazy, Suspense, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { Theme, Heading, Text, Flex } from '@radix-ui/themes'
import { browserSessionStorage, rememberSessionToken, takeSessionToken } from '@/client/sessionToken'
import { createStudioClient, type StudioClient, type OpenedWorkspace } from '@/client/studioClient'
import { ScreenErrorBoundary } from '@/workspace/ScreenErrorBoundary'
import type { WorkflowScreenProps } from '@/canvas/WorkflowScreen'
import type { OpenTarget } from '@/domain/drilldown'
import type { CanvasSelection } from '@/canvas/graph/selection'
import type { Workspace } from '@/domain/workspace'
import { createEditorSessions, EditorSessionsContext } from '@/app/editorSessions'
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
import { readWorkspaceParam } from '@/workspace/initialPath'
import {
  backTo,
  breadcrumbTrail,
  openView,
  setSelection,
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
  const guard = useUnsavedGuardState()
  // Editor sessions are keyed by path, so each opened workspace gets its own.
  const [sessions, setSessions] = useState(createEditorSessions)
  const built = useMemo(() => client ?? (token === null ? null : createStudioClient({ token })), [client, token])
  const path = initialPath ?? readWorkspaceParam(window.location.search)
  const depth = stack.length - 1
  const top = stack[depth] ?? WORKSPACE_VIEW

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!guard.hasDirty()) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [guard])

  // What was asked while a save ran: only the latest request is kept, so two clicks or two Enters act once.
  const queued = useRef<(() => void) | null>(null)
  function waitForSave(): void {
    void guard.whenIdle().then(() => {
      const run = queued.current
      queued.current = null
      run?.()
    })
  }
  function commitStack(change: (stack: StudioView[]) => StudioView[], focus?: boolean): void {
    if (focus !== undefined) setFocusOnOpen(focus)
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
    // TODO(#21): a guard's key is assumed to be a workflow session's path; `useUnsavedGuard` should take `onDiscard`.
    for (const r of pending.discarded) sessions.drop(r.key)
    pending.commit()
    setPending(null)
  }
  /**
   * Every change to the stack goes through here as a function of the current stack, so that two changes in one event
   * compose. The next stack is worked out from the rendered one, only to ask what it would discard. `focus` says whether
   * the canvas of the new view takes focus.
   */
  function navigate(change: (stack: StudioView[]) => StudioView[], focus?: boolean): void {
    // A save in flight finishes first, so the view it belongs to isn't left while it can still fail.
    if (guard.busy()) {
      queued.current = () => navigate(change, focus)
      waitForSave()
      return
    }
    guarded(discardedBy(guard.registrations(), stack, change(stack), false), () => commitStack(change, focus))
  }
  function changeOpened(next: OpenedWorkspace | null): void {
    if (guard.busy()) {
      queued.current = () => changeOpened(next)
      waitForSave()
      return
    }
    guarded(discardedBy(guard.registrations(), stack, [WORKSPACE_VIEW], true), () => {
      setOpened(next)
      setSessions(createEditorSessions())
      commitStack(() => [WORKSPACE_VIEW])
    })
  }
  function openTarget(target: OpenTarget, from: ViewOrigin | null): void {
    navigate((s) => openView(s, viewFor(target, from)), true)
  }
  function selectIn(selection: CanvasSelection): void {
    // A selection never leaves a view, so it needs no question.
    commitStack((s) => setSelection(s, depth, selection))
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
            {built ? (
              <WorkspaceScreen
                client={built}
                initialPath={path}
                opened={opened}
                onOpenedChange={changeOpened}
                onSelect={(artifact) => navigate((s) => openView(s, { screen: 'workflow', ref: artifact.ref }), false)}
                onCreated={created}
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
