import { Badge, Button, Code, Text } from '@radix-ui/themes'
import { linkState, loadErrorText, type OpenTarget } from '@/domain/drilldown'
import type { Reference } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import { plainValue } from '@/canvas/fieldValues'

export interface ReferenceLinkProps {
  workspace: Workspace
  reference: Reference | undefined
  /** Shown as it is when there is no `reference`. */
  value: unknown
  onOpen?: (t: OpenTarget) => void
}

/** The id a link names, and whether its target is loaded, failed to load or is missing; a loaded one can be opened. */
export function ReferenceLink({ workspace, reference, value, onOpen }: ReferenceLinkProps) {
  if (reference === undefined) {
    return (
      <Code variant="ghost" className="break-all">
        {value === undefined ? 'not set' : plainValue(value)}
      </Code>
    )
  }
  const state = linkState(workspace, reference)
  if (state.state === 'missing') {
    return (
      <Badge color="amber" variant="soft" size="2" className="h-auto max-w-full whitespace-normal break-all">
        {state.message}
      </Badge>
    )
  }
  const { artifact } = state
  const id = (
    <Code variant="ghost" className="break-all">
      {reference.targetId}
    </Code>
  )
  if (state.state === 'broken') {
    return (
      <span className="flex flex-col items-start gap-1">
        {id}
        <Text size="1" color="red" className="break-all">
          {artifact.ref.kind} at {artifact.path} failed to load: {loadErrorText(artifact)}
        </Text>
      </span>
    )
  }
  const crossBundle = artifact.ref.bundle !== reference.from.bundle
  return (
    <span className="flex flex-col items-start gap-1">
      {id}
      <Text size="1" color="gray" className="break-all">
        resolved as a <Code variant="ghost">{artifact.ref.kind}</Code> at {artifact.path}
      </Text>
      {onOpen && state.open && state.openLabel && (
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
