import { Fragment, type ReactNode } from 'react'

/**
 * `text` with a line-break opportunity after each `.`, `/` and `:`, so a long path or variable path wraps between
 * its parts rather than in the middle of a name. The text itself is unchanged.
 */
export function breakable(text: string): ReactNode {
  const parts = text.split(/(?<=[./:])/)
  if (parts.length < 2) return text
  return parts.map((part, i) => (
    <Fragment key={i}>
      {part}
      {i < parts.length - 1 && <wbr />}
    </Fragment>
  ))
}
