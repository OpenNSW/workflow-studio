import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button, Code, Heading, Text } from '@radix-ui/themes'
import { ChevronRightIcon } from '@radix-ui/react-icons'
import type { Artifact, LoadError } from '@/domain/artifacts/types'
import { plainLoadError } from '@/domain/drilldown'
import type { Bundle, Workspace } from '@/domain/workspace'
import { buildReferenceIndex, type ReferenceIndex } from '@/domain/references'
import { workspaceProblems } from '@/domain/workspaceProblems'
import { PathText } from '@/ui/PathText'
import { ErrorDetails } from '@/ui/ErrorDetails'
import {
  filterWorkflows,
  groupWorkflows,
  macroFolders,
  orderBundles,
  workflowName,
  type WorkflowGroup,
  type WorkflowRow,
  type WorkspaceListState,
} from '@/workspace/workflowGroups'

const KIND_ORDER = ['workflow', 'task_template', 'subtask_template', 'generic_template', 'static_data', 'html_template']

/** Groups artifacts by kind: the known kinds first, in their usual order, then any other kind by name. */
function groupByKind(artifacts: Artifact[]): { kind: string; artifacts: Artifact[] }[] {
  const groups = new Map<string, Artifact[]>()
  for (const artifact of artifacts) {
    const list = groups.get(artifact.ref.kind) ?? []
    list.push(artifact)
    groups.set(artifact.ref.kind, list)
  }
  const rank = (kind: string): number => {
    const i = KIND_ORDER.indexOf(kind)
    return i === -1 ? KIND_ORDER.length : i
  }
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
    .map(([kind, list]) => ({ kind, artifacts: list }))
}

function ErrorLine({ error, kind }: { error: LoadError; kind?: string }) {
  const { summary, detail } = plainLoadError(error, kind)
  return (
    <div className="rounded-(--radius-2) border border-(--red-a6) bg-(--red-a2) px-2.5 py-1.5">
      <ErrorDetails summary={summary} detail={detail} />
    </div>
  )
}

const EMPTY_LIST_STATE: WorkspaceListState = { query: '', taskGroupsOpen: new Set() }

const NO_PINS: Map<string, 'macro' | 'task'> = new Map()

/** The artifact a click on a problem asked to see: its bundle opens and the item scrolls into view. `seq` makes a repeat request count. */
export interface RevealRequest {
  path: string
  seq: number
}

/** A row opens when the parent can show its kind: a workflow on its canvas, a task template as a task. */
const OPENABLE_KINDS = ['workflow', 'task_template']

function ArtifactItem({
  artifact,
  onSelect,
  runBy = [],
  reason = null,
  badge = null,
}: {
  artifact: Artifact
  onSelect?: (artifact: Artifact) => void
  runBy?: string[]
  reason?: string | null
  badge?: 'Macro' | 'Task' | null
}) {
  const { ref, rowPath, path, loadError, warnings } = artifact
  const id = ref.id || rowPath || 'row without an id'
  const name = ref.kind === 'workflow' ? workflowName(artifact) : ''
  const shown = name !== '' ? name : id
  const text = (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-2">
        <Text size="2" weight="medium" className="[overflow-wrap:anywhere]">
          {shown}
        </Text>
        {badge !== null && (
          <Badge color={badge === 'Macro' ? 'indigo' : 'gray'} variant="soft" size="1">
            {badge}
          </Badge>
        )}
        {ref.version !== '' && (
          <Badge color="gray" variant="soft" size="1">
            {`v${ref.version}`}
          </Badge>
        )}
      </span>
      {shown !== id && (
        <Code variant="ghost" size="1" color="gray" className="[overflow-wrap:anywhere]">
          {id}
        </Code>
      )}
      {path !== '' && <PathText path={path} />}
    </span>
  )
  return (
    <li
      data-artifact-path={path}
      className="flex flex-col gap-1.5 border-t border-(--gray-a4) px-2 py-1.5 first:border-t-0"
    >
      {onSelect && OPENABLE_KINDS.includes(ref.kind) ? (
        <button
          type="button"
          data-artifact-kind={ref.kind}
          data-artifact-id={ref.id}
          aria-label={`${shown === id ? id : `${shown}, ${id}`}${ref.version === '' ? '' : ` v${ref.version}`}`}
          onClick={() => onSelect(artifact)}
          className="flex w-full cursor-pointer items-center gap-3 rounded-(--radius-2) border-0 bg-transparent px-2 py-1.5 text-left hover:bg-(--accent-a3) focus-visible:outline-2 -outline-offset-2 outline-(--focus-8)"
        >
          {text}
          <ChevronRightIcon className="shrink-0 text-(--gray-9)" />
        </button>
      ) : (
        <div className="px-2 py-1.5">{text}</div>
      )}
      {(runBy.length > 0 || reason !== null || warnings.length > 0 || loadError) && (
        <div className="flex flex-col gap-1.5 px-2">
          {runBy.length > 0 && (
            <Text size="1" color="gray">
              {`Run by task template${runBy.length > 1 ? 's' : ''} ${runBy.join(', ')}`}
            </Text>
          )}
          {reason !== null && (
            <Text size="1" color="gray">
              {reason}
            </Text>
          )}
          {warnings.map((w) => (
            <Text key={`${w.code}${w.pointer ?? ''}`} size="1" color="amber">
              {w.message}
            </Text>
          ))}
          {loadError && <ErrorLine error={loadError} kind={ref.kind} />}
        </div>
      )}
    </li>
  )
}

/** Whether a filter is set and one of the bundle's workflows passes it. */
function hasMatch(bundle: Bundle, query: string): boolean {
  if (query.trim() === '') return false
  const rows = bundle.artifacts
    .filter((a) => a.ref.kind === 'workflow')
    .map((artifact): WorkflowRow => ({ artifact, runBy: [], reason: null }))
  return filterWorkflows(rows, query).length > 0
}

const itemKey = (a: Artifact): string => `${a.path}\0${a.ref.id}\0${a.ref.version}`

function ItemList({ children }: { children: React.ReactNode }) {
  return (
    <ul className="m-0 list-none overflow-hidden rounded-(--radius-2) border border-(--gray-a4) p-0">{children}</ul>
  )
}

function GroupHeading({ group, count }: { group: WorkflowGroup; count: number }) {
  return (
    <Heading as="h4" size="1" weight="medium" color="gray" className="uppercase tracking-wide">
      {group.title}{' '}
      <Badge color="gray" variant="soft" radius="full">
        {count}
      </Badge>
    </Heading>
  )
}

function Rows({
  rows,
  onSelect,
  badge = null,
}: {
  rows: readonly WorkflowRow[]
  onSelect?: (artifact: Artifact) => void
  badge?: 'Macro' | 'Task' | null
}) {
  return (
    <ItemList>
      {rows.map(({ artifact, runBy, reason }) => (
        <ArtifactItem
          key={itemKey(artifact)}
          artifact={artifact}
          onSelect={onSelect}
          runBy={runBy}
          reason={reason}
          badge={badge}
        />
      ))}
    </ItemList>
  )
}

/** Macro workflows, grouped by process folder when there is more than one. */
function MacroRows({ rows, onSelect }: { rows: readonly WorkflowRow[]; onSelect?: (artifact: Artifact) => void }) {
  const folders = macroFolders(rows)
  if (folders.length < 2) return <Rows rows={rows} onSelect={onSelect} badge="Macro" />
  return (
    <div className="flex flex-col gap-3">
      {folders.map(({ folder, rows: inFolder }) => (
        <div key={folder} role="group" aria-label={`Folder ${folder}`} className="flex flex-col gap-1">
          <span className="text-(length:--font-size-2) font-semibold text-(--gray-12)">{`${folder === '' ? '(bundle root)' : folder} (${inFolder.length})`}</span>
          <Rows rows={inFolder} onSelect={onSelect} badge="Macro" />
        </div>
      ))}
    </div>
  )
}

/**
 * A bundle's workflows: macro workflows first and open, by process folder; task workflows behind a button, because
 * they are reached by opening a task; then the rest. A filter keeps the matching rows and opens every group that has one.
 */
function WorkflowGroups({
  artifacts,
  index,
  query,
  tasksOpen,
  onToggleTasks,
  onSelect,
}: {
  artifacts: Artifact[]
  index: ReferenceIndex
  query: string
  tasksOpen: boolean
  onToggleTasks: () => void
  onSelect?: (artifact: Artifact) => void
}) {
  const filtering = query.trim() !== ''
  const groups = groupWorkflows(artifacts, index)
    .map((group) => ({ group, rows: filterWorkflows(group.rows, query) }))
    .filter(({ rows }) => rows.length > 0)
  if (groups.length === 0) {
    return (
      <Text size="2" color="gray">
        No workflow matches “{query.trim()}”.
      </Text>
    )
  }
  return (
    <div className="flex flex-col gap-4 border-l-2 border-(--gray-a4) pl-3">
      {groups.map(({ group, rows }) => {
        if (group.key === 'task') {
          const open = tasksOpen || filtering
          return (
            <div key={group.key} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-3">
                <GroupHeading group={group} count={rows.length} />
                <button
                  type="button"
                  data-workflow-group="task"
                  aria-expanded={open}
                  disabled={filtering}
                  onClick={onToggleTasks}
                  className="flex cursor-pointer items-center gap-1 rounded-(--radius-2) border-0 bg-transparent px-1.5 py-0.5 text-(length:--font-size-1) text-(--accent-11) hover:bg-(--accent-a3)"
                >
                  <ChevronRightIcon className={open ? 'rotate-90' : undefined} />
                  Show task workflows
                </button>
              </div>
              <div hidden={!open}>
                <Rows rows={rows} onSelect={onSelect} badge="Task" />
              </div>
            </div>
          )
        }
        return (
          <div key={group.key} className="flex flex-col gap-1.5">
            <GroupHeading group={group} count={rows.length} />
            {group.key === 'macro' ? (
              <MacroRows rows={rows} onSelect={onSelect} />
            ) : (
              <Rows rows={rows} onSelect={onSelect} />
            )}
          </div>
        )
      })}
    </div>
  )
}

function BundleSection({
  bundle,
  index,
  open,
  chosenOpen,
  onChoose,
  problems,
  query,
  tasksOpen,
  onToggleTasks,
  reveal,
  onSelect,
  onNewWorkflow,
}: {
  bundle: Bundle
  index: ReferenceIndex
  open: boolean
  /** Whether the user opened or closed this bundle; null while they haven't. */
  chosenOpen: boolean | null
  onChoose: (open: boolean) => void
  problems: { errors: number; warnings: number }
  query: string
  tasksOpen: boolean
  onToggleTasks: () => void
  reveal?: RevealRequest
  onSelect?: (artifact: Artifact) => void
  onNewWorkflow?: () => void
}) {
  const groups = groupByKind(bundle.artifacts)
  const details = useRef<HTMLDetailsElement>(null)
  // What the user chose by opening or closing the bundle wins over the default `open`; a bundle opened by a filter match stays open.
  const [chosen, setChosen] = useState<boolean | null>(chosenOpen)
  const [seenOpen, setSeenOpen] = useState(open)
  if (seenOpen !== open) {
    setSeenOpen(open)
    if (open) setChosen(true)
  }
  useEffect(() => {
    if (reveal === undefined || !bundle.artifacts.some((a) => a.path === reveal.path)) return
    const root = details.current
    if (root === null) return
    root.open = true
    const item = [...root.querySelectorAll<HTMLElement>('[data-artifact-path]')].find(
      (el) => el.getAttribute('data-artifact-path') === reveal.path,
    )
    item?.scrollIntoView?.({ block: 'center' })
  }, [reveal, bundle.artifacts])
  return (
    <details
      ref={details}
      data-bundle={bundle.name}
      open={chosen ?? open}
      onToggle={(event) => {
        const next = event.currentTarget.open
        setChosen(next)
        if (next !== (chosenOpen ?? open)) onChoose(next)
      }}
      className="group overflow-hidden rounded-(--radius-3) border border-(--gray-a5) bg-(--color-panel-solid)"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 select-none hover:bg-(--gray-a2) focus-visible:outline-2 -outline-offset-2 outline-(--focus-8) [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="transition-transform group-open:rotate-90" />
        <Heading as="h2" size="3">
          {bundle.name}
        </Heading>
        <Badge color="gray" variant="soft" radius="full">
          {bundle.artifacts.length}
        </Badge>
        {problems.errors > 0 && (
          <Badge color="red" variant="soft" radius="full">
            {`${problems.errors} can’t load`}
          </Badge>
        )}
        {problems.warnings > 0 && (
          <Badge color="amber" variant="soft" radius="full">
            {`${problems.warnings} ${problems.warnings === 1 ? 'warning' : 'warnings'}`}
          </Badge>
        )}
      </summary>
      <div className="flex flex-col gap-4 border-t border-(--gray-a4) px-4 py-4">
        {bundle.manifestError && <ErrorLine error={bundle.manifestError} kind="manifest" />}
        {groups.length === 0 && !bundle.manifestError && (
          <div className="flex flex-col items-start gap-2">
            <Text size="2">This bundle has no artifacts yet.</Text>
            <Text size="2" color="gray">
              A workflow is the series of tasks a consignment goes through.
            </Text>
            {onNewWorkflow && (
              <Button size="2" variant="soft" onClick={onNewWorkflow}>
                New workflow
              </Button>
            )}
          </div>
        )}
        {groups.map(({ kind, artifacts }) => (
          <section key={kind} className="flex flex-col gap-2">
            <Heading as="h3" size="2" color="gray">
              {kind === '' ? 'invalid rows' : kind}{' '}
              <Badge color="gray" variant="soft" radius="full">
                {artifacts.length}
              </Badge>
            </Heading>
            {kind === 'workflow' ? (
              <WorkflowGroups
                artifacts={artifacts}
                index={index}
                query={query}
                tasksOpen={tasksOpen}
                onToggleTasks={onToggleTasks}
                onSelect={onSelect}
              />
            ) : (
              <ItemList>
                {artifacts.map((artifact) => (
                  <ArtifactItem key={itemKey(artifact)} artifact={artifact} onSelect={onSelect} />
                ))}
              </ItemList>
            )}
          </section>
        ))}
      </div>
    </details>
  )
}

/**
 * Bundles, each with its artifacts grouped by kind; bundles with an entry macro come first. The selected bundle is
 * expanded; with no selection a lone bundle is.
 */
export function BundleList({
  workspace,
  selectedBundle = null,
  pins = NO_PINS,
  onSelect,
  onNewWorkflow,
  listState,
  onListStateChange,
  reveal,
}: {
  workspace: Workspace
  selectedBundle?: string | null
  /** Pinned workflow levels by workflow path; they override the levels inferred from links. */
  pins?: Map<string, 'macro' | 'task'>
  /** When given, each workflow and task template is a button that calls it. */
  onSelect?: (artifact: Artifact) => void
  /** When given, an empty bundle offers "New workflow" and calls it with the bundle's name. */
  onNewWorkflow?: (bundle: string) => void
  /** The list's state, when the parent keeps it; the list keeps its own without it. */
  listState?: WorkspaceListState
  onListStateChange?: (next: WorkspaceListState) => void
  /** Opens the bundle that holds this artifact and scrolls to it. */
  reveal?: RevealRequest
}) {
  const index = useMemo(() => buildReferenceIndex(workspace, pins), [workspace, pins])
  const problems = useMemo(() => workspaceProblems(workspace), [workspace])
  const [own, setOwn] = useState<WorkspaceListState>(EMPTY_LIST_STATE)
  const state = listState ?? own
  const change = (next: WorkspaceListState) => {
    if (listState === undefined) setOwn(next)
    onListStateChange?.(next)
  }
  if (workspace.bundles.length === 0) {
    return (
      <Text size="2" color="gray">
        This workspace has no bundles.
      </Text>
    )
  }
  const only = workspace.bundles.length === 1
  return (
    <div className="flex flex-col gap-3">
      {orderBundles(workspace.bundles, index).map((bundle) => {
        const own = problems.items.filter((item) => item.bundle === bundle.name)
        const errors = own.filter((item) => item.severity === 'error').length
        return (
          <BundleSection
            key={bundle.name}
            bundle={bundle}
            index={index}
            onSelect={onSelect}
            onNewWorkflow={
              onNewWorkflow && bundle.manifestError === null ? () => onNewWorkflow(bundle.name) : undefined
            }
            problems={{ errors, warnings: own.length - errors }}
            query={state.query}
            tasksOpen={state.taskGroupsOpen.has(bundle.name)}
            onToggleTasks={() => {
              const open = new Set(state.taskGroupsOpen)
              if (!open.delete(bundle.name)) open.add(bundle.name)
              change({ ...state, taskGroupsOpen: open })
            }}
            chosenOpen={state.bundlesOpen?.get(bundle.name) ?? null}
            onChoose={(next) => change({ ...state, bundlesOpen: new Map(state.bundlesOpen).set(bundle.name, next) })}
            reveal={reveal}
            open={bundle.name === selectedBundle || (selectedBundle === null && only) || hasMatch(bundle, state.query)}
          />
        )
      })}
    </div>
  )
}
