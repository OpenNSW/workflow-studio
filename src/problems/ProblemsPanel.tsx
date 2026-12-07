import { useEffect, useRef } from 'react'
import { Badge, Text } from '@radix-ui/themes'
import type { SaveProblem } from '@/domain/saveCheck'
import type { Problem } from '@/domain/validation/problem'
import { placeOf } from '@/problems/place'

export interface ProblemsPanelProps {
  problems: readonly Problem[]
  /** The problem to move focus to when the panel shows, such as the first one that refused a save. */
  highlight?: Pick<SaveProblem, 'code' | 'path' | 'pointer'> | null
  /** Why the check couldn't run; shown instead of the list. */
  failure?: string | null
  /** Said above the list, such as where a problem that isn't in the open file is. */
  note?: string | null
  onActivate: (problem: Problem) => void
}

const nameOf = (p: Problem): string =>
  `${p.severity === 'error' ? 'Error' : 'Warning'}: ${p.message} — ${p.path}, ${placeOf(p)}`

const same = (a: Pick<SaveProblem, 'code' | 'path' | 'pointer'>, b: Problem): boolean =>
  a.code === b.code && a.path === b.path && a.pointer === b.pointer

/** The problems of what is open, errors first; each is a button that goes to where it is. */
export function ProblemsPanel({ problems, highlight, failure, note, onActivate }: ProblemsPanelProps) {
  const refs = useRef(new Map<Problem, HTMLButtonElement>())
  useEffect(() => {
    if (!highlight) return
    const found = problems.find((p) => same(highlight, p))
    if (found !== undefined) refs.current.get(found)?.focus()
  }, [highlight, problems])
  return (
    <section aria-label="Problems" className="flex flex-col gap-2 p-4">
      {note != null && (
        <Text size="2" color="amber" role="status">
          {note}
        </Text>
      )}
      {failure ? (
        <Text size="2" color="red" role="status">
          Checking failed: {failure}
        </Text>
      ) : problems.length === 0 ? (
        <Text size="2" color="gray">
          No problems.
        </Text>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {problems.map((p, i) => (
            <li key={`${p.code}:${p.path}:${p.pointer}:${i}`}>
              <button
                type="button"
                aria-label={nameOf(p)}
                ref={(el) => {
                  if (el === null) refs.current.delete(p)
                  else refs.current.set(p, el)
                }}
                onClick={() => onActivate(p)}
                className="flex w-full cursor-pointer flex-col items-start gap-1 rounded-(--radius-3) border border-(--gray-a5) bg-transparent px-3 py-2 text-left hover:bg-(--gray-a3) focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--focus-8)"
              >
                <span className="flex items-start gap-2">
                  <Badge color={p.severity === 'error' ? 'red' : 'amber'} variant="solid" size="1" aria-hidden="true">
                    {p.severity === 'error' ? 'Error' : 'Warning'}
                  </Badge>
                  <Text size="2">{p.message}</Text>
                </span>
                <Text size="1" color="gray" className="break-words">
                  {p.path} · {placeOf(p)}
                </Text>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
