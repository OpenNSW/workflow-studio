import { Button } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import { countLabel, type ProblemCounts } from '@/problems/counts'

export interface ProblemsButtonProps {
  counts: ProblemCounts
  /** Whether the problems are showing. */
  expanded: boolean
  onToggle: () => void
}

/** The toolbar's problem count, red with errors and amber with only warnings; it shows or hides the problems. */
export function ProblemsButton({ counts, expanded, onToggle }: ProblemsButtonProps) {
  const color = counts.errors > 0 ? 'red' : counts.warnings > 0 ? 'amber' : 'gray'
  return (
    <Button size="2" variant="soft" color={color} aria-expanded={expanded} onClick={onToggle} title="Show problems">
      {color !== 'gray' && <ExclamationTriangleIcon />}
      {countLabel(counts)}
    </Button>
  )
}
