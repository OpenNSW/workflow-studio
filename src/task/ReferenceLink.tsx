import { Badge, Button, Code, Text } from '@radix-ui/themes'
import { linkState, type OpenTarget } from '@/domain/drilldown'
import type { Reference } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import { plainValue } from '@/canvas/fieldValues'
import { PathText } from '@/ui/PathText'

export interface ReferenceLinkProps {
  workspace: Workspace
  reference: Reference | undefined
  /** Shown as it is when there is no `reference`. */
  value: unknown
  onOpen?: (t: OpenTarget) => void
}

const DOT_COLOR = { resolved: 'bg-(--green-9)', broken: 'bg-(--red-9)' } as const

/** The id a link names, with a dot for whether its target is loaded or failed to load; a loaded one can be opened. */
export function ReferenceLink({ workspace, reference, value, onOpen }: ReferenceLinkProps) {
  if (reference === undefined) {
    return (
      <Code variant="ghost" className="[overflow-wrap:anywhere]">
        {value === undefined ? 'not set' : plainValue(value)}
      </Code>
    )
  }
  const state = linkState(workspace, reference)
  if (state.state === 'missing') {
    return (
      <span className="flex min-w-0 flex-col items-start gap-1">
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-(--amber-9)" />
          <Code variant="ghost" className="[overflow-wrap:anywhere]">
            {reference.targetId}
          </Code>
        </span>
        <Badge
          color="amber"
          variant="soft"
          size="1"
          className="h-auto max-w-full whitespace-normal [overflow-wrap:anywhere]"
        >
          {state.message}
        </Badge>
      </span>
    )
  }
  const { artifact } = state
  const crossBundle = artifact.ref.bundle !== reference.from.bundle
  return (
    <span className="flex min-w-0 flex-col items-start gap-1">
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT_COLOR[state.state]}`} />
        <Code variant="ghost" className="[overflow-wrap:anywhere]">
          {reference.targetId}
        </Code>
      </span>
      {state.state === 'broken' ? (
        <Text size="1" color="red">
          failed to load
        </Text>
      ) : (
        <span className="flex min-w-0 max-w-full flex-wrap items-center gap-x-1">
          <Text size="1" color="gray">
            resolved · {artifact.ref.kind} ·
          </Text>
          <PathText path={artifact.path} />
        </span>
      )}
      {state.state === 'resolved' && onOpen && state.open && state.openLabel && (
        <Button
          size="1"
          variant="soft"
          aria-label={
            crossBundle
              ? `${state.openLabel}: workflow ${artifact.ref.id} in bundle ${artifact.ref.bundle}`
              : state.openLabel
          }
          onClick={() => state.open && onOpen(state.open)}
        >
          {state.openLabel}
        </Button>
      )}
    </span>
  )
}
