import { useState, type FormEvent } from 'react'
import { Button, Callout, Flex, Text, TextField } from '@radix-ui/themes'
import { InfoCircledIcon } from '@radix-ui/react-icons'

/** Asks for the session token when the page was opened without the link the terminal printed. */
export function SessionTokenPrompt({ onSubmit }: { onSubmit: (token: string) => void }) {
  const [token, setToken] = useState('')

  function submit(event: FormEvent) {
    event.preventDefault()
    onSubmit(token.trim())
  }

  return (
    <form onSubmit={submit}>
      <Flex direction="column" gap="4">
        <Callout.Root size="1">
          <Callout.Icon>
            <InfoCircledIcon />
          </Callout.Icon>
          <Callout.Text>
            Open the link printed in the terminal where the studio runs. It carries the session token.
          </Callout.Text>
        </Callout.Root>
        <Flex direction="column" gap="1">
          <Text as="label" htmlFor="session-token" size="2" weight="medium">
            Session token
          </Text>
          <TextField.Root
            id="session-token"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            spellCheck={false}
            autoComplete="off"
          />
        </Flex>
        <Flex>
          <Button type="submit" disabled={token.trim() === ''}>
            Use token
          </Button>
        </Flex>
      </Flex>
    </form>
  )
}
