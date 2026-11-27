import { useState } from 'react'
import { Button, Callout } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { SaveProblem } from '@/domain/saveCheck'
import type { SaveError } from '@/canvas/useWorkflowEditor'

export interface SaveProblemsProps {
  problems: SaveProblem[]
  saveError: SaveError | null
  reloadError: string | null
  /** The workflow's path: a problem in it can be shown on the canvas. */
  path: string
  onShow: (problem: SaveProblem) => void
  onCopy: () => Promise<void>
  onDiscard: () => void
  onReplaceLayout: () => void
}

/**
 * Why the last save didn't happen, or what it found: the blocking problems (each a button that shows its place on the
 * canvas), the warnings, and a save error with the ways out of it.
 */
export function SaveProblems({
  problems,
  saveError,
  reloadError,
  path,
  onShow,
  onCopy,
  onDiscard,
  onReplaceLayout,
}: SaveProblemsProps) {
  const [copyNote, setCopyNote] = useState<string | null>(null)
  const errors = problems.filter((p) => p.severity === 'error')
  const warnings = problems.filter((p) => p.severity === 'warning')
  if (errors.length === 0 && warnings.length === 0 && saveError === null && reloadError === null) return null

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
      {errors.length > 0 && (
        <Callout.Root color="red" size="1" role="alert">
          <Callout.Icon>
            <ExclamationTriangleIcon />
          </Callout.Icon>
          <Callout.Text>
            Nothing was saved. Fix {errors.length === 1 ? 'this' : 'these'} first:
            <span className="mt-1 flex flex-col gap-1">
              {errors.map((p, i) => (
                <span key={`${p.code}:${p.pointer}:${i}`}>
                  {p.path === path ? (
                    <Button variant="ghost" size="1" color="red" onClick={() => onShow(p)} className="!m-0 text-left">
                      {p.message}
                    </Button>
                  ) : (
                    <span>
                      {p.message} ({p.path})
                    </span>
                  )}
                </span>
              ))}
            </span>
          </Callout.Text>
        </Callout.Root>
      )}
      {warnings.length > 0 && (
        <Callout.Root color="amber" size="1">
          <Callout.Icon>
            <ExclamationTriangleIcon />
          </Callout.Icon>
          <Callout.Text>
            Saved, with {warnings.length === 1 ? 'a warning' : 'warnings'}: {warnings.map((p) => p.message).join('; ')}
          </Callout.Text>
        </Callout.Root>
      )}
      {saveError !== null && (
        <Callout.Root color="red" size="1" role="alert">
          <Callout.Icon>
            <ExclamationTriangleIcon />
          </Callout.Icon>
          <Callout.Text>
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
          </Callout.Text>
        </Callout.Root>
      )}
      {reloadError !== null && (
        <Callout.Root color="red" size="1" role="alert">
          <Callout.Icon>
            <ExclamationTriangleIcon />
          </Callout.Icon>
          <Callout.Text>{reloadError}</Callout.Text>
        </Callout.Root>
      )}
    </div>
  )
}
