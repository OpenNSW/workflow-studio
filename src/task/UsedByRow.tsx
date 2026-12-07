import { useId } from 'react'
import { Button, Link, Text } from '@radix-ui/themes'
import { taskTarget, type OpenTarget } from '@/domain/drilldown'
import type { Reference } from '@/domain/references'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { breakable } from '@/ui/breakable'

export interface UsedByRowProps {
  workspace: Workspace
  /** A reference from a task template to the workflow. */
  reference: Reference
  onOpen?: (t: OpenTarget) => void
}

/**
 * One task template that runs the workflow, on one line: its id, which opens its editor, and a button that opens the
 * task. Its path is in the tooltip and the id's accessible description.
 */
export function UsedByRow({ workspace, reference, onOpen }: UsedByRowProps) {
  const descriptionId = useId()
  const { from } = reference
  const template = findArtifact(workspace, from)
  const id = <span className="font-mono text-[0.95em] [overflow-wrap:break-word]">{breakable(from.id)}</span>
  const described = template ? { title: template.path, 'aria-describedby': descriptionId } : {}
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {onOpen && template ? (
        <Link asChild size="2">
          <button
            type="button"
            {...described}
            onClick={() => onOpen({ screen: 'template', ref: from })}
            className="min-w-0 cursor-pointer border-0 bg-transparent p-0 text-left"
          >
            {id}
          </button>
        </Link>
      ) : (
        <Text size="2" {...described} className="min-w-0">
          {id}
        </Text>
      )}
      {template && (
        <span id={descriptionId} className="sr-only">
          {template.path}
        </span>
      )}
      {onOpen && (
        <Button
          size="1"
          variant="soft"
          aria-label={`Open task ${from.id}`}
          onClick={() => onOpen(taskTarget(from.bundle, from.id))}
        >
          Open task
        </Button>
      )}
    </span>
  )
}
