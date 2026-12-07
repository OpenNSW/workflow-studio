import { useState } from 'react'
import { Button, Callout } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { SaveError } from '@/canvas/useWorkflowEditor'

export interface SaveErrorNoticeProps {
  saveError: SaveError | null
  reloadError: string | null
  onCopy: () => Promise<void>
  onDiscard: () => void
  onReplaceLayout: () => void
}

function Failure({ children }: { children: React.ReactNode }) {
  return (
    <Callout.Root color="red" size="1" role="alert">
      <Callout.Icon>
        <ExclamationTriangleIcon />
      </Callout.Icon>
      <Callout.Text>{children}</Callout.Text>
    </Callout.Root>
  )
}

/**
 * Why a save failed, and the ways out: after a conflict, copy the edits or discard them and reload from disk; after a
 * layout file that isn't a layout, replace it. Also why a reload failed.
 */
export function SaveErrorNotice({ saveError, reloadError, onCopy, onDiscard, onReplaceLayout }: SaveErrorNoticeProps) {
  const [copyNote, setCopyNote] = useState<string | null>(null)
  if (saveError === null && reloadError === null) return null

  async function copy(): Promise<void> {
    try {
      await onCopy()
      setCopyNote('Copied.')
    } catch (e) {
      setCopyNote(`Couldn’t copy: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return (
    <div className="flex flex-col gap-2 border-b border-(--gray-a5) px-4 py-2">
      {saveError !== null && (
        <Failure>
          {saveError.message}
          <span className="mt-2 flex flex-wrap gap-2">
            {saveError.conflict && (
              <>
                <Button size="1" variant="soft" onClick={() => void copy()}>
                  Copy my workflow JSON
                </Button>
                <Button size="1" variant="soft" color="red" onClick={onDiscard}>
                  Discard my edits and reload from disk
                </Button>
              </>
            )}
            {saveError.replaceLayout && (
              <Button size="1" variant="soft" color="red" onClick={onReplaceLayout}>
                Replace the layout file and save
              </Button>
            )}
          </span>
          {copyNote !== null && <span className="mt-1 block">{copyNote}</span>}
        </Failure>
      )}
      {reloadError !== null && <Failure>{reloadError}</Failure>}
    </div>
  )
}
