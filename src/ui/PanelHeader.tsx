import { useState } from 'react'
import { CheckIcon, CopyIcon, Cross2Icon } from '@radix-ui/react-icons'
import { Button, Code, Heading, IconButton, Text } from '@radix-ui/themes'

export interface PanelHeaderProps {
  /** What the panel shows: `Node`, `Edge`, `Workflow`. */
  kind: string
  title: string
  /** The identifier the title stands for, shown small and monospaced with a button that copies it. */
  id?: string
  /** The one thing to do with it; the button is named `accessibleName`. */
  primary?: { label: string; accessibleName: string; onClick: () => void }
  /** A short line of guidance under the title, such as how else to open what the panel shows. */
  hint?: string
  /** Renders a close button that clears what the panel shows. */
  onClose?: () => void
}

/**
 * The top of a panel tab's content: what is shown, its title and id, its main action and a close button. It stays in view
 * while the content scrolls.
 */
export function PanelHeader({ kind, title, id, primary, hint, onClose }: PanelHeaderProps) {
  const [copied, setCopied] = useState(false)
  function copy(): void {
    if (id === undefined) return
    void navigator.clipboard.writeText(id).then(
      () => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1500)
      },
      () => setCopied(false),
    )
  }
  return (
    <div className="sticky top-0 z-[1] -mx-5 flex items-start gap-3 border-b border-(--gray-a4) bg-(--color-panel-solid) px-5 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Text size="1" color="gray" weight="medium">
          {kind}
        </Text>
        <Heading as="h2" size="4" title={title} className="line-clamp-2 break-words">
          {title}
        </Heading>
        {hint !== undefined && (
          <Text size="1" color="gray">
            {hint}
          </Text>
        )}
        {id !== undefined && (
          <span className="flex min-w-0 items-center gap-1">
            <Code variant="ghost" size="1" color="gray" className="min-w-0 [overflow-wrap:anywhere]">
              {id}
            </Code>
            <IconButton
              size="1"
              variant="ghost"
              color="gray"
              aria-label="Copy id"
              title={copied ? 'Copied' : 'Copy id'}
              onClick={copy}
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
            </IconButton>
          </span>
        )}
      </div>
      {primary && (
        <Button size="2" aria-label={primary.accessibleName} onClick={primary.onClick}>
          {primary.label}
        </Button>
      )}
      {onClose && (
        <IconButton size="2" variant="ghost" color="gray" aria-label="Clear selection" onClick={onClose}>
          <Cross2Icon />
        </IconButton>
      )}
    </div>
  )
}
