import { Fragment } from 'react'
import { Button, Text } from '@radix-ui/themes'

export interface Crumb {
  label: string
  onActivate?: () => void
}

/** The path to the current screen. Every crumb but the last goes back to its screen; the last marks the current one. */
export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="m-0 flex list-none items-center gap-2 p-0">
        {crumbs.map((crumb, i) => {
          const last = i === crumbs.length - 1
          return (
            <Fragment key={`${i}\0${crumb.label}`}>
              {i > 0 && (
                <li aria-hidden="true" className="text-(--gray-9)">
                  ›
                </li>
              )}
              <li>
                {last ? (
                  <Text size="2" weight="medium" aria-current="page">
                    {crumb.label}
                  </Text>
                ) : (
                  <Button variant="ghost" color="gray" size="2" onClick={crumb.onActivate}>
                    {crumb.label}
                  </Button>
                )}
              </li>
            </Fragment>
          )
        })}
      </ol>
    </nav>
  )
}
