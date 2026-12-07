import { Badge, Button, Code, Link, Text } from '@radix-ui/themes'
import { linkState, type OpenTarget } from '@/domain/drilldown'
import type { Reference } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import { plainValue } from '@/canvas/fieldValues'
import { PathText } from '@/ui/PathText'
import { FormPreviewPopover } from '@/task/FormPreviewPopover'

export interface ReferenceLinkProps {
  workspace: Workspace
  reference: Reference | undefined
  /** Shown as it is when there is no `reference`. */
  value: unknown
  /** Makes the id a link to what it names, and adds the open button unless `openButton` is false. */
  onOpen?: (t: OpenTarget) => void
  openButton?: boolean
}

const DOT_COLOR = { resolved: 'bg-(--green-9)', broken: 'bg-(--red-9)' } as const

/**
 * The id a link names, with a dot for whether its target is loaded or failed to load; a loaded one can be opened. A link to
 * a form also offers a preview of the form in place.
 */
export function ReferenceLink({ workspace, reference, value, onOpen, openButton = true }: ReferenceLinkProps) {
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
  const isForm = artifact.model?.kind === 'generic_template' && artifact.model.shape === 'form'
  const crossBundle = artifact.ref.bundle !== reference.from.bundle
  return (
    <span className="flex min-w-0 flex-col items-start gap-1">
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT_COLOR[state.state]}`} />
        {state.state === 'resolved' && onOpen && state.idOpen ? (
          <Link asChild>
            <button
              type="button"
              onClick={() => state.idOpen && onOpen(state.idOpen)}
              className="cursor-pointer border-0 bg-transparent p-0 text-left"
            >
              <Code variant="ghost" className="[overflow-wrap:anywhere]">
                {reference.targetId}
              </Code>
            </button>
          </Link>
        ) : (
          <Code variant="ghost" className="[overflow-wrap:anywhere]">
            {reference.targetId}
          </Code>
        )}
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
      {state.state === 'resolved' && isForm && (
        <FormPreviewPopover
          workspace={workspace}
          artifact={artifact}
          onOpen={onOpen && state.idOpen ? () => state.idOpen && onOpen(state.idOpen) : undefined}
        />
      )}
      {openButton && state.state === 'resolved' && onOpen && state.open && state.openLabel && (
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
