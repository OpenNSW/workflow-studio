import { useMemo, useState } from 'react'
import { Theme, Heading, Text, Flex } from '@radix-ui/themes'
import { browserSessionStorage, rememberSessionToken, takeSessionToken } from '@/client/sessionToken'
import { createStudioClient, type StudioClient } from '@/client/studioClient'
import { SessionTokenPrompt } from '@/workspace/SessionTokenPrompt'
import { WorkspaceScreen } from '@/workspace/WorkspaceScreen'
import { readWorkspaceParam } from '@/workspace/initialPath'

function readToken(): string | null {
  return takeSessionToken(window.location, browserSessionStorage(), (url) => window.history.replaceState(null, '', url))
}

/**
 * Without a `client`, the app takes the session token from the URL fragment (or session storage) and builds one; it
 * sends no request until the user opens or creates a workspace.
 */
export function App({ client, initialPath }: { client?: StudioClient; initialPath?: string }) {
  const [token, setToken] = useState<string | null>(() => (client ? null : readToken()))
  const built = useMemo(() => client ?? (token === null ? null : createStudioClient({ token })), [client, token])
  const path = initialPath ?? readWorkspaceParam(window.location.search)

  return (
    <Theme appearance="inherit" accentColor="indigo" radius="medium">
      <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-8 px-6 py-14">
        <Flex direction="column" gap="1">
          <Heading size="7">Workflow Studio</Heading>
          <Text color="gray">Visual editor for OpenNSW workflows.</Text>
        </Flex>
        {built ? (
          <WorkspaceScreen client={built} initialPath={path} />
        ) : (
          <SessionTokenPrompt
            onSubmit={(value) => {
              rememberSessionToken(value, browserSessionStorage())
              setToken(value)
            }}
          />
        )}
      </main>
    </Theme>
  )
}
