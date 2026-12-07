import { Button, Callout } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { SaveProblem } from '@/domain/saveCheck'

/** Why a save wasn't made: the first problem that stopped it, with a way to the Problems tab. Nothing without one. */
export function RefusalNotice({ problems, onShow }: { problems: readonly SaveProblem[]; onShow: () => void }) {
  if (problems.length === 0) return null
  const more = problems.length - 1
  return (
    <div className="border-b border-(--gray-a5) px-4 py-2">
      <Callout.Root color="red" size="1" role="alert">
        <Callout.Icon>
          <ExclamationTriangleIcon />
        </Callout.Icon>
        <Callout.Text>
          Nothing was saved: {problems[0].message}
          {more > 0 && ` (and ${more} more)`}.{' '}
          <Button variant="ghost" size="1" color="red" onClick={onShow} className="!m-0">
            Show problems
          </Button>
        </Callout.Text>
      </Callout.Root>
    </div>
  )
}
