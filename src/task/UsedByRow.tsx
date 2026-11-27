import { Button, Code, Text } from '@radix-ui/themes'
import type { OpenTarget } from '@/domain/drilldown'
import type { Reference } from '@/domain/references'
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
      <Code variant="ghost" className="break-all">
        {from.id}
      </Code>
      {template && (
        <Text size="1" color="gray" className="break-all">
          {template.path}
        </Text>
      )}
      {onOpen && (
        <Button
          size="1"
          variant="soft"
          aria-label={`Open task ${from.id}`}
          onClick={() => onOpen({ screen: 'task', bundle: from.bundle, templateId: from.id, kinds: ['task_template'] })}
        >
          Open task
        </Button>
      )}
    </span>
  )
}
