import { plural } from '@/domain/validation/text'

export interface ProblemCounts {
  errors: number
  warnings: number
}

/** The count a problems button reads: `No problems`, `1 error` or `1 error, 2 warnings`. */
export function countLabel({ errors, warnings }: ProblemCounts): string {
  if (errors + warnings === 0) return 'No problems'
  return [errors > 0 ? plural(errors, 'error') : '', warnings > 0 ? plural(warnings, 'warning') : '']
    .filter((p) => p !== '')
    .join(', ')
}
