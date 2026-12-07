import { createElement, lazy, Suspense, useMemo, useState, type ComponentType } from 'react'
import { Theme, Heading, Text, Flex } from '@radix-ui/themes'
import { browserSessionStorage, rememberSessionToken, takeSessionToken } from '@/client/sessionToken'
import { createStudioClient, type StudioClient, type OpenedWorkspace } from '@/client/studioClient'
import { ScreenErrorBoundary } from '@/workspace/ScreenErrorBoundary'
import type { WorkflowScreenProps } from '@/canvas/WorkflowScreen'
import type { OpenTarget } from '@/domain/drilldown'
import type { CanvasSelection } from '@/canvas/graph/selection'
import type { Crumb } from '@/workspace/Breadcrumbs'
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

/**
 * Without a `client`, the app takes the session token from the URL fragment (or session storage) and builds one; it
 * sends no request until the user opens or creates a workspace.
 */
export function App({ client, initialPath }: { client?: StudioClient; initialPath?: string }) {
  const [token, setToken] = useState<string | null>(() => (client ? null : readToken()))
  const [opened, setOpened] = useState<OpenedWorkspace | null>(null)
  const [stack, setStack] = useState<StudioView[]>([WORKSPACE_VIEW])
  const [attempt, setAttempt] = useState(0)
  // Focus moves into a canvas that opens from the keyboard or a crumb, not one that opens from the bundle list.
  const [focusOnOpen, setFocusOnOpen] = useState(false)
  const built = useMemo(() => client ?? (token === null ? null : createStudioClient({ token })), [client, token])
  const path = initialPath ?? readWorkspaceParam(window.location.search)
  const depth = stack.length - 1
  const top = stack[depth] ?? WORKSPACE_VIEW
  /**
   * Every change to the stack goes through here, as a function of the current stack so that two changes in one event
   * (select, then open) compose. `focus` says whether the canvas of the new view takes focus.
   */
  function navigate(change: (stack: StudioView[]) => StudioView[], focus?: boolean): void {
    if (focus !== undefined) setFocusOnOpen(focus)
    setStack(change)
  }
  function openTarget(target: OpenTarget, from: ViewOrigin | null): void {
    navigate((s) => openView(s, viewFor(target, from)), true)
  }
  function selectIn(selection: CanvasSelection): void {
    navigate((s) => setSelection(s, depth, selection))
  }
  const crumbs: Crumb[] = breadcrumbTrail(stack).map(({ label, depth: to }) => ({
    label,
    onActivate: to === null ? undefined : () => navigate((s) => backTo(s, to), true),
  }))

  return (
    <Theme appearance="inherit" accentColor="indigo" radius="medium">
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
            {createElement(workflowScreenFor(attempt), {
              key: `${depth}:${viewKey(top)}`,
              opened,
              view: top,
              crumbs,
              autoFocus: focusOnOpen,
              onOpen: openTarget,
              onSelectionChange: selectIn,
            })}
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
              onOpenedChange={(next) => {
                setOpened(next)
                navigate(() => [WORKSPACE_VIEW])
              }}
              onSelect={(artifact) => navigate((s) => openView(s, { screen: 'workflow', ref: artifact.ref }), false)}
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
    </Theme>
  )
}
