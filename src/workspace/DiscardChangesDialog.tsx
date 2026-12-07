import { AlertDialog, Button, Flex } from '@radix-ui/themes'

/** Asks whether to throw away the listed unsaved changes. Closing it any way but the discard button keeps them. */
export function DiscardChangesDialog({
  messages,
  onKeep,
  onDiscard,
}: {
  messages: readonly string[]
  onKeep: () => void
  onDiscard: () => void
}) {
  return (
    <AlertDialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onKeep()
      }}
    >
      <AlertDialog.Content maxWidth="460px">
        <AlertDialog.Title>Discard unsaved changes?</AlertDialog.Title>
        <AlertDialog.Description size="2">Going on throws these away:</AlertDialog.Description>
        <ul className="mt-2 mb-0 list-disc pl-5 text-(length:--font-size-2)">
          {messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
        <Flex gap="3" mt="4" justify="end">
          <AlertDialog.Cancel>
            <Button variant="soft" color="gray">
              Keep editing
            </Button>
          </AlertDialog.Cancel>
          <AlertDialog.Action>
            <Button color="red" onClick={onDiscard}>
              Discard changes
            </Button>
          </AlertDialog.Action>
        </Flex>
      </AlertDialog.Content>
    </AlertDialog.Root>
  )
}
