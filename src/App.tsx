import { useMemo, useState } from 'react'
import { Theme, Heading, Text, Flex } from '@radix-ui/themes'
import { browserSessionStorage, rememberSessionToken, takeSessionToken } from '@/client/sessionToken'
import { createStudioClient, type StudioClient, type OpenedWorkspace } from '@/client/studioClient'
import { findArtifact } from '@/domain/workspace'
import { WorkflowView } from '@/canvas/WorkflowView'
import { Breadcrumbs } from '@/workspace/Breadcrumbs'
import { SessionTokenPrompt } from '@/workspace/SessionTokenPrompt'
import { WorkspaceScreen } from '@/workspace/WorkspaceScreen'
import { readWorkspaceParam } from '@/workspace/initialPath'
import { backTo, openView, type StudioView } from '@/workspace/viewStack'

function readToken(): string | null {
  return takeSessionToken(window.location, browserSessionStorage(), (url) => window.history.replaceState(null, '', url))
}

const WORKSPACE_VIEW: StudioView = { screen: 'workspace' }

function WorkflowScreen({
  opened,
  view,
  onBack,
}: {
  opened: OpenedWorkspace
  view: Extract<StudioView, { screen: 'workflow' }>
  onBack: () => void
}) {
  const artifact = findArtifact(opened.workspace, view.ref)
  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center gap-6 border-b border-(--gray-a5) bg-(--color-panel-solid) px-5 py-2.5">
        <Heading size="3">Workflow Studio</Heading>
        <Breadcrumbs crumbs={[{ label: view.ref.bundle, onActivate: onBack }, { label: view.ref.id }]} />
      </header>
      <main className="min-h-0 flex-1">
        {artifact ? (
          <WorkflowView key={artifact.path} workspace={opened.workspace} store={opened.store} artifact={artifact} />
        ) : (
          <div className="p-6">
            <Text color="gray">This workflow is no longer in the workspace.</Text>
          </div>
        )}
      </main>
    </div>
  )
}

/**
 * Without a `client`, the app takes the session token from the URL fragment (or session storage) and builds one; it
 * sends no request until the user opens or creates a workspace.
 */
export function App({ client, initialPath }: { client?: StudioClient; initialPath?: string }) {
  const [token, setToken] = useState<string | null>(() => (client ? null : readToken()))
  const [opened, setOpened] = useState<OpenedWorkspace | null>(null)
  const [stack, setStack] = useState<StudioView[]>([WORKSPACE_VIEW])
  const built = useMemo(() => client ?? (token === null ? null : createStudioClient({ token })), [client, token])
  const path = initialPath ?? readWorkspaceParam(window.location.search)
  const top = stack[stack.length - 1] ?? WORKSPACE_VIEW

  return (
    <Theme appearance="inherit" accentColor="indigo" radius="medium">
      {top.screen === 'workflow' && opened ? (
        <WorkflowScreen opened={opened} view={top} onBack={() => setStack((s) => backTo(s, 0))} />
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
                setStack([WORKSPACE_VIEW])
              }}
              onSelect={(artifact) => setStack((s) => openView(s, { screen: 'workflow', ref: artifact.ref }))}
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
