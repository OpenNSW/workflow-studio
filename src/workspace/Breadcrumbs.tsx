import { Fragment } from 'react'
import { Badge, Link, Text } from '@radix-ui/themes'

export interface Crumb {
  /** The crumb's id text, which `data-crumb` carries. */
  label: string
  /** What to show instead of `label`; `label` then goes in the tooltip. */
  title?: string
  /** A bundle crumb that goes nowhere is a badge. */
  kind?: 'bundle' | 'node' | 'view'
  /** What `data-crumb` carries when it must differ from `label`. */
  id?: string
  /** Without it, a crumb that isn't the last is plain text. */
  onActivate?: () => void
}

/**
 * Which flex classes a crumb gets: the middle crumbs shrink first, the first and the current crumb keep at least 8
 * characters, and the current crumb shrinks last.
 */
function sizing(i: number, last: boolean): string {
  if (last) return 'min-w-0 min-w-[8ch] shrink-[0.2]'
  if (i === 0) return 'min-w-0 min-w-[8ch] shrink-[0.5]'
  return 'min-w-0 shrink'
}

/**
 * The path to the current screen, on one line. Every crumb but the last that has an `onActivate` goes back to its
 * screen; the last marks the current one. A crumb that doesn't fit is cut with an ellipsis and keeps its full name and
 * id in its tooltip.
 */
export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="m-0 flex list-none flex-nowrap items-center gap-2 overflow-hidden p-0">
        {crumbs.map((crumb, i) => {
          const last = i === crumbs.length - 1
          const shown = crumb.title ?? crumb.label
          const tooltip = shown === crumb.label ? undefined : `${shown} (${crumb.label})`
          return (
            <Fragment key={`${i}\0${crumb.label}`}>
              {i > 0 && (
                <li aria-hidden="true" className="shrink-0 text-(--gray-9)">
                  ›
                </li>
              )}
              <li
                data-crumb={crumb.id ?? crumb.label}
                title={tooltip}
                className={`flex items-center ${sizing(i, last)}`}
              >
                {last ? (
                  <Text size="2" weight="medium" aria-current="page" className="truncate">
                    {shown}
                  </Text>
                ) : crumb.onActivate === undefined ? (
                  crumb.kind === 'bundle' ? (
                    <Badge color="gray" variant="soft" size="2" className="min-w-0 max-w-full">
                      <span className="truncate">{shown}</span>
                    </Badge>
                  ) : (
                    <Text size="2" color="gray" className="truncate">
                      {shown}
                    </Text>
                  )
                ) : (
                  <Link asChild size="2" underline="hover" color="gray" highContrast>
                    <button
                      type="button"
                      onClick={crumb.onActivate}
                      className="min-w-0 cursor-pointer truncate! border-0 bg-transparent p-0"
                    >
                      {shown}
                    </button>
                  </Link>
                )}
              </li>
            </Fragment>
          )
        })}
      </ol>
    </nav>
  )
}
