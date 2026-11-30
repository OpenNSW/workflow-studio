export interface ProblemCounts {
  errors: number
  warnings: number
}

/** The count a problems button reads: `No problems`, `1 error` or `1 error, 2 warnings`. */
export function countLabel({ errors, warnings }: ProblemCounts): string {
  if (errors + warnings === 0) return 'No problems'
  const part = (n: number, noun: string): string => (n === 0 ? '' : `${n} ${noun}${n === 1 ? '' : 's'}`)
  return [part(errors, 'error'), part(warnings, 'warning')].filter((p) => p !== '').join(', ')
}
