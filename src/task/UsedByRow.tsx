import { Button, Code, Link } from '@radix-ui/themes'
import { taskTarget, type OpenTarget } from '@/domain/drilldown'
import type { Reference } from '@/domain/references'
import { PathText } from '@/ui/PathText'
import { findArtifact, type Workspace } from '@/domain/workspace'

export interface UsedByRowProps {
  workspace: Workspace
  /** A reference from a task template to the workflow. */
  reference: Reference
  onOpen?: (t: OpenTarget) => void
}

/** One task template that runs the workflow, with its path and a button that opens the task. */
export function UsedByRow({ workspace, reference, onOpen }: UsedByRowProps) {
  const { from } = reference
  const template = findArtifact(workspace, from)
  return (
    <span className="flex flex-col items-start gap-1">
      {onOpen && template ? (
        <Link asChild>
          <button
            type="button"
            onClick={() => onOpen({ screen: 'template', ref: from })}
            className="cursor-pointer border-0 bg-transparent p-0 text-left"
          >
            <Code variant="ghost" className="[overflow-wrap:anywhere]">
              {from.id}
            </Code>
          </button>
        </Link>
      ) : (
        <Code variant="ghost" className="[overflow-wrap:anywhere]">
          {from.id}
        </Code>
      )}
      {template && <PathText path={template.path} />}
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
