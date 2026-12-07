import type { ReactNode } from 'react'
import { Text } from '@radix-ui/themes'

/**
 * A field's visible name: a human title, the JSON key it edits beside it as a caption, and an optional hint below. The
 * control inside carries the key as its accessible name.
 */
export function Labelled({
  title,
  name,
  hint,
  children,
}: {
  title: string
  name: string
  hint?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-baseline gap-2">
        <Text size="2" weight="medium">
          {title}
        </Text>
        <Text size="1" color="gray" className="font-mono opacity-70">
          {name}
        </Text>
      </div>
      {children}
      {hint !== undefined && (
        <Text size="1" color="gray">
          {hint}
        </Text>
      )}
    </div>
  )
}

/** A titled block of fields. */
export function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <Text size="2" weight="bold">
        {title}
      </Text>
      {children}
    </section>
  )
}
