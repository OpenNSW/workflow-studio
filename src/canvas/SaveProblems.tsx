import { Button, Callout } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { SaveProblem } from '@/domain/saveCheck'

export interface SaveProblemsProps {
  /** The errors in files the save would have written; they are why it didn't happen. */
  blocking: SaveProblem[]
  /** What the check found that didn't stop a save that went through. */
  notes: SaveProblem[]
  /** The workflow's path: a problem in it can be shown on the canvas. */
  path: string
  onShow: (problem: SaveProblem) => void
}

/**
 * The save check's results: the problems that blocked the save (each in this workflow a button that shows its place on
 * the canvas), and what it found that blocked nothing. Errors of the save itself are in `SaveErrorNotice`.
 */
export function SaveProblems({ blocking, notes, path, onShow }: SaveProblemsProps) {
  if (blocking.length === 0 && notes.length === 0) return null
  return (
    <div className="flex flex-col gap-2 border-b border-(--gray-a5) px-4 py-2">
      {blocking.length > 0 && (
        <Callout.Root color="red" size="1" role="alert">
          <Callout.Icon>
            <ExclamationTriangleIcon />
          </Callout.Icon>
          <Callout.Text>
            Nothing was saved. Fix {blocking.length === 1 ? 'this' : 'these'} first:
            <span className="mt-1 flex flex-col gap-1">
              {blocking.map((p, i) => (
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
      {notes.length > 0 && (
        <Callout.Root color="amber" size="1">
          <Callout.Icon>
            <ExclamationTriangleIcon />
          </Callout.Icon>
          <Callout.Text>
            Saved. The check also found, in files this save didn’t write or as warnings:{' '}
            {notes.map((p) => p.message).join('; ')}
          </Callout.Text>
        </Callout.Root>
      )}
    </div>
  )
}
