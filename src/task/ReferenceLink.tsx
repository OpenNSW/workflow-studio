import { useId } from 'react'
import { Button, Link, Text } from '@radix-ui/themes'
import { linkState, type OpenTarget } from '@/domain/drilldown'
import { linkTitle } from '@/domain/displayNames'
import type { Reference, ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import { plainValue } from '@/canvas/fieldValues'
import { Mono, NotSet } from '@/canvas/inspectorParts'
import { breakable } from '@/ui/breakable'
import { FormPreviewPopover } from '@/task/FormPreviewPopover'

export interface ReferenceLinkProps {
  workspace: Workspace
  reference: Reference | undefined
  /** Shown as it is when there is no `reference`. */
  value: unknown
  /** Makes the link open what it names, and adds the open button unless `openButton` is false. */
  onOpen?: (t: OpenTarget) => void
  openButton?: boolean
  /** Lets a link to a task template read its render config's title. */
  index?: ReferenceIndex
  /** Shows the target's id even when it has a title, for a title already on screen. */
  byId?: boolean
}

const STATUS = {
  resolved: { dot: 'bg-(--green-9)', word: 'Resolved' },
  missing: { dot: 'bg-(--amber-9)', word: 'Missing' },
  broken: { dot: 'bg-(--red-9)', word: 'Failed to load' },
} as const

function StatusDot({ state }: { state: keyof typeof STATUS }) {
  return (
    <span
      role="img"
      aria-label={STATUS[state].word}
      title={STATUS[state].word}
      className={`mt-1.5 inline-block size-2 shrink-0 self-start rounded-full ${STATUS[state].dot}`}
    />
  )
}

/**
 * A link on one line: a dot for whether its target resolved, is missing or failed to load, then the target's title, or
 * its id when it has none. The id, kind, path and state are in the tooltip and in the link's accessible description. A
 * resolved target can be opened; a form also offers a labelled preview, and other targets an open button.
 */
export function ReferenceLink({
  workspace,
  reference,
  value,
  onOpen,
  openButton = true,
  index,
  byId = false,
}: ReferenceLinkProps) {
  const descriptionId = useId()
  if (reference === undefined) return value === undefined ? <NotSet /> : <Mono>{plainValue(value)}</Mono>
  const state = linkState(workspace, reference)
  const artifact = state.state === 'missing' ? null : state.artifact
  const title = !byId && state.state === 'resolved' && artifact !== null ? linkTitle(workspace, artifact, index) : null
  const id = reference.targetId
  const description =
    state.state === 'missing'
      ? state.message
      : `${title === null ? '' : `${id} · `}${state.state === 'resolved' ? 'resolved · ' : ''}${artifact?.ref.kind} · ${artifact?.path}`
  const tooltip =
    state.state === 'missing'
      ? `${id} · ${state.message}`
      : `${id} · ${artifact?.ref.kind} · ${artifact?.path} · ${STATUS[state.state].word.toLowerCase()}`
  const text =
    title === null ? <span className="font-mono text-[0.95em] [overflow-wrap:break-word]">{breakable(id)}</span> : title
  const open = state.state === 'resolved' && onOpen && state.idOpen ? state.idOpen : null
  const isForm =
    state.state === 'resolved' && artifact?.model?.kind === 'generic_template' && artifact.model.shape === 'form'
  const crossBundle = artifact !== null && artifact.ref.bundle !== reference.from.bundle
  return (
    <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1">
      <span className="inline-flex min-w-0 items-baseline gap-2">
        <StatusDot state={state.state} />
        {open !== null && onOpen ? (
          <Link asChild size="2">
            <button
              type="button"
              title={tooltip}
              aria-describedby={descriptionId}
              onClick={() => onOpen(open)}
              className="min-w-0 cursor-pointer border-0 bg-transparent p-0 text-left"
            >
              {text}
            </button>
          </Link>
        ) : (
          <Text size="2" title={tooltip} aria-describedby={descriptionId} className="min-w-0">
            {text}
          </Text>
        )}
        {state.state !== 'resolved' && (
          <Text size="1" color={state.state === 'missing' ? 'amber' : 'red'} className="shrink-0">
            {state.state === 'missing' ? 'missing' : 'failed to load'}
          </Text>
        )}
        <span id={descriptionId} className="sr-only">
          {description}
        </span>
      </span>
      {isForm && artifact !== null && (
        <FormPreviewPopover
          workspace={workspace}
          artifact={artifact}
          onOpen={open !== null && onOpen ? () => onOpen(open) : undefined}
        />
      )}
      {openButton && state.state === 'resolved' && onOpen && state.open && state.openLabel && (
        <Button
          size="1"
          variant="soft"
          aria-label={
            crossBundle
              ? `${state.openLabel}: workflow ${artifact?.ref.id} in bundle ${artifact?.ref.bundle}`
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
