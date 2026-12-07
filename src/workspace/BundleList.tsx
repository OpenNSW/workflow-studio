import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Badge, Button, Code, Heading, Text } from '@radix-ui/themes'
import { ChevronRightIcon, ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { Artifact, LoadError } from '@/domain/artifacts/types'
import { artifactTitle } from '@/domain/displayNames'
import { plainLoadError } from '@/domain/drilldown'
import type { Bundle, Workspace } from '@/domain/workspace'
import { buildReferenceIndex, type ReferenceIndex } from '@/domain/references'
import { workspaceProblems } from '@/domain/workspaceProblems'
import { ErrorDetails } from '@/ui/ErrorDetails'
import {
  categoryLabel,
  categoryOf,
  groupByCategory,
  isOpenable,
  notOpenableReason,
  searchArtifacts,
  shownTab,
  tabLabel,
  tabOf,
  tabsOf,
  type KindTab,
  type SearchGroup,
} from '@/workspace/artifactKinds'
import {
  groupWorkflows,
  macroFolders,
  orderBundles,
  type WorkflowRow,
  type WorkspaceListState,
} from '@/workspace/workflowGroups'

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

/** The artifact a click on a problem asked to see: its bundle and tab show and the item scrolls into view. `seq` makes a repeat request count. */
export interface RevealRequest {
  path: string
  seq: number
}

type Tag = 'Macro' | 'Task' | null

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** What the list needs to draw a row: the artifact's own title, and the path of a row to highlight. */
interface RowContext {
  titleOf: (artifact: Artifact) => string
  onSelect?: (artifact: Artifact) => void
  highlighted: string | null
}

/**
 * One artifact on one line: its title, its id when that differs, a Macro or Task tag and a warning count. The path,
 * version, who runs it and its warnings are in a card that shows on hover or keyboard focus, and describe the button. A
 * file that can't load says why under the line, because it needs fixing before anything else.
 */
function ArtifactRow({
  artifact,
  context,
  runBy = [],
  reason = null,
  tag = null,
}: {
  artifact: Artifact
  context: RowContext
  runBy?: string[]
  reason?: string | null
  tag?: Tag
}) {
  const cardId = useId()
  const { ref, rowPath, path, loadError, warnings } = artifact
  const id = ref.id || rowPath || 'row without an id'
  const title = context.titleOf(artifact)
  const shown = title !== '' ? title : id
  const openable = context.onSelect !== undefined && isOpenable(artifact)
  const category = categoryOf(artifact)
  const line = (
    <>
      <span
        className={`min-w-0 shrink truncate text-(length:--font-size-2) font-medium ${openable ? 'text-(--gray-12)' : 'text-(--gray-11)'}`}
      >
        {shown}
      </span>
      {shown !== id && (
        <Code variant="ghost" size="1" color="gray" className="min-w-0 shrink-[2] truncate opacity-80">
          {id}
        </Code>
      )}
      <span className="flex-1" />
      {tag !== null && (
        <Badge color={tag === 'Macro' ? 'indigo' : 'gray'} variant="soft" size="1" className="shrink-0">
          {tag}
        </Badge>
      )}
      {warnings.length > 0 && (
        <span aria-hidden className="flex shrink-0 items-center gap-1 text-(length:--font-size-1) text-(--amber-11)">
          <ExclamationTriangleIcon />
          {warnings.length}
        </span>
      )}
      {openable && (
        <ChevronRightIcon
          aria-hidden
          className="shrink-0 text-(--gray-8) group-hover/row:text-(--gray-11) group-focus-within/row:text-(--gray-11)"
        />
      )}
    </>
  )
  const lineClass = 'flex h-9 w-full min-w-0 items-center gap-2 px-3'
  return (
    <li
      data-artifact-path={path}
      className={`group/row relative border-t border-(--gray-a3) first:border-t-0 ${
        context.highlighted === path ? 'bg-(--accent-a3)' : ''
      }`}
    >
      {openable ? (
        <button
          type="button"
          data-artifact-kind={ref.kind}
          data-artifact-id={ref.id}
          aria-label={`${shown === id ? id : `${shown}, ${id}`}${ref.version === '' ? '' : ` v${ref.version}`}`}
          aria-describedby={cardId}
          onClick={() => context.onSelect?.(artifact)}
          className={`${lineClass} cursor-pointer rounded-(--radius-2) border-0 bg-transparent text-left hover:bg-(--gray-a2) focus-visible:outline-2 -outline-offset-2 outline-(--focus-8)`}
        >
          {line}
        </button>
      ) : (
        <div className={lineClass} title={notOpenableReason(category)}>
          {line}
        </div>
      )}
      <div
        id={cardId}
        role="tooltip"
        className="pointer-events-none invisible absolute top-[calc(100%-4px)] left-3 z-20 flex max-w-[min(40rem,calc(100%-1.5rem))] flex-col gap-1 rounded-(--radius-3) border border-(--gray-a5) bg-(--color-panel-solid) px-3 py-2 opacity-0 shadow-(--shadow-4) transition-[opacity,visibility] delay-0 duration-100 group-hover/row:visible group-hover/row:opacity-100 group-hover/row:delay-500 group-has-[:focus-visible]/row:visible group-has-[:focus-visible]/row:opacity-100"
      >
        {path !== '' && (
          <span className="font-mono text-(length:--font-size-1) text-(--gray-11) [overflow-wrap:anywhere]">
            {path}
          </span>
        )}
        {ref.version !== '' && (
          <Text size="1" color="gray">
            {`v${ref.version}`}
          </Text>
        )}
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
        {!isOpenable(artifact) && (
          <Text size="1" color="gray">
            {notOpenableReason(category)}
          </Text>
        )}
        {warnings.map((w) => (
          <Text key={`${w.code}${w.pointer ?? ''}`} size="1" color="amber">
            {w.message}
          </Text>
        ))}
      </div>
      {loadError && (
        <div className="px-3 pb-2">
          <ErrorLine error={loadError} kind={ref.kind} />
        </div>
      )}
    </li>
  )
}

const itemKey = (a: Artifact): string => `${a.path}\0${a.ref.id}\0${a.ref.version}`

function ItemList({ children }: { children: ReactNode }) {
  return (
    <ul className="m-0 list-none rounded-(--radius-3) border border-(--gray-a4) bg-(--color-panel-solid) p-0">
      {children}
    </ul>
  )
}

function GroupHeading({ title, count, level = 4 }: { title: string; count: number; level?: 3 | 4 }) {
  return (
    <Heading
      as={level === 3 ? 'h3' : 'h4'}
      size="1"
      weight="medium"
      color="gray"
      className="flex items-center gap-1.5 uppercase tracking-wide"
    >
      {title}{' '}
      <Text size="1" color="gray" weight="regular" className="normal-case tabular-nums">
        {count}
      </Text>
    </Heading>
  )
}

function Rows({ rows, context, tag = null }: { rows: readonly WorkflowRow[]; context: RowContext; tag?: Tag }) {
  return (
    <ItemList>
      {rows.map(({ artifact, runBy, reason }) => (
        <ArtifactRow
          key={itemKey(artifact)}
          artifact={artifact}
          context={context}
          runBy={runBy}
          reason={reason}
          tag={tag}
        />
      ))}
    </ItemList>
  )
}

/** Macro workflows, grouped by process folder when there is more than one and some folder holds two or more. */
function MacroRows({ rows, context }: { rows: readonly WorkflowRow[]; context: RowContext }) {
  const folders = macroFolders(rows)
  // A folder per workflow says nothing the row doesn't, so such a list stays flat.
  if (folders.length < 2 || folders.every((f) => f.rows.length === 1)) {
    return <Rows rows={rows} context={context} tag="Macro" />
  }
  return (
    <div className="flex flex-col gap-4">
      {folders.map(({ folder, rows: inFolder }) => (
        <div key={folder} role="group" aria-label={`Folder ${folder}`} className="flex flex-col gap-1.5">
          <span className="px-1 text-(length:--font-size-1) font-medium text-(--gray-11)">{`${folder === '' ? '(bundle root)' : folder} (${inFolder.length})`}</span>
          <Rows rows={inFolder} context={context} tag="Macro" />
        </div>
      ))}
    </div>
  )
}

/**
 * A bundle's workflows: macro workflows first, by process folder; task workflows behind a button, because they are
 * reached by opening a task; then the rest.
 */
function WorkflowGroups({
  artifacts,
  index,
  tasksOpen,
  onToggleTasks,
  context,
}: {
  artifacts: Artifact[]
  index: ReferenceIndex
  tasksOpen: boolean
  onToggleTasks: () => void
  context: RowContext
}) {
  const groups = groupWorkflows(artifacts, index)
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => {
        if (group.key === 'task') {
          return (
            <div key={group.key} className="flex flex-col gap-2">
              <div className="flex items-center gap-3">
                <GroupHeading title={group.title} count={group.rows.length} />
                <button
                  type="button"
                  data-workflow-group="task"
                  aria-expanded={tasksOpen}
                  onClick={onToggleTasks}
                  className="flex cursor-pointer items-center gap-1 rounded-(--radius-2) border-0 bg-transparent px-1.5 py-0.5 text-(length:--font-size-1) text-(--accent-11) hover:bg-(--accent-a3) focus-visible:outline-2 outline-(--focus-8)"
                >
                  <ChevronRightIcon className={`transition-transform ${tasksOpen ? 'rotate-90' : ''}`} />
                  Show task workflows
                </button>
              </div>
              <div hidden={!tasksOpen}>
                <Rows rows={group.rows} context={context} tag="Task" />
              </div>
            </div>
          )
        }
        return (
          <div key={group.key} className="flex flex-col gap-2">
            <GroupHeading title={group.title} count={group.rows.length} />
            {group.key === 'macro' ? (
              <MacroRows rows={group.rows} context={context} />
            ) : (
              <Rows rows={group.rows} context={context} />
            )}
          </div>
        )
      })}
    </div>
  )
}

/** The files the studio has no screen for, by category, under a line saying so. */
function OtherFiles({ artifacts, context }: { artifacts: Artifact[]; context: RowContext }) {
  return (
    <div className="flex flex-col gap-6">
      <Text size="1" color="gray">
        Listed for reference; the studio doesn’t open these files on their own.
      </Text>
      {groupByCategory(artifacts).map(({ category, artifacts: list }) => (
        <section key={category} className="flex flex-col gap-2">
          <GroupHeading title={categoryLabel(category)} count={list.length} />
          <ItemList>
            {list.map((artifact) => (
              <ArtifactRow key={itemKey(artifact)} artifact={artifact} context={context} />
            ))}
          </ItemList>
        </section>
      ))}
    </div>
  )
}

/** Moves focus between the buttons of a list with the arrow keys, Home and End. */
function arrowFocus(event: KeyboardEvent<HTMLElement>, selector: string, keys: { next: string; previous: string }) {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(selector)]
  const at = items.indexOf(document.activeElement as HTMLElement)
  if (at === -1) return
  let next = -1
  if (event.key === keys.next) next = (at + 1) % items.length
  else if (event.key === keys.previous) next = (at - 1 + items.length) % items.length
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = items.length - 1
  if (next === -1) return
  event.preventDefault()
  items[next].focus()
  return items[next]
}

/** The kind tabs of a bundle, as a row of pills; the arrow keys move between them and select. */
function KindTabs({
  bundle,
  selected,
  onSelect,
  idFor,
}: {
  bundle: Bundle
  selected: KindTab
  onSelect: (tab: KindTab) => void
  idFor: (tab: KindTab, part: 'tab' | 'panel') => string
}) {
  return (
    <div
      role="tablist"
      aria-label="Artifact kinds"
      className="flex flex-wrap gap-1"
      onKeyDown={(event) => {
        const focused = arrowFocus(event, '[role="tab"]', { next: 'ArrowRight', previous: 'ArrowLeft' })
        const tab = focused?.dataset.kindTab as KindTab | undefined
        if (tab !== undefined) onSelect(tab)
      }}
    >
      {tabsOf(bundle).map(({ tab, count }) => {
        const on = tab === selected
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            id={idFor(tab, 'tab')}
            data-kind-tab={tab}
            aria-selected={on}
            aria-controls={idFor(tab, 'panel')}
            tabIndex={on ? 0 : -1}
            onClick={() => onSelect(tab)}
            className={`flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-0 px-3 text-(length:--font-size-2) focus-visible:outline-2 outline-(--focus-8) ${
              on
                ? 'bg-(--gray-a4) font-medium text-(--gray-12)'
                : 'bg-transparent text-(--gray-11) hover:bg-(--gray-a3) hover:text-(--gray-12)'
            }`}
          >
            {tabLabel(tab)} <span className="text-(length:--font-size-1) text-(--gray-10) tabular-nums">{count}</span>
          </button>
        )
      })}
    </div>
  )
}

/** The selected bundle: its kind tabs and, under them, the rows of the selected kind. Every panel is rendered, the others hidden. */
function BundlePanel({
  bundle,
  index,
  kind,
  onKind,
  tasksOpen,
  onToggleTasks,
  context,
  onNewWorkflow,
}: {
  bundle: Bundle
  index: ReferenceIndex
  kind: KindTab | undefined
  onKind: (tab: KindTab) => void
  tasksOpen: boolean
  onToggleTasks: () => void
  context: RowContext
  onNewWorkflow?: () => void
}) {
  const base = useId()
  const idFor = (tab: KindTab, part: 'tab' | 'panel'): string => `${base}-${part}-${tab}`
  const selected = shownTab(bundle, kind)
  const byTab = new Map<KindTab, Artifact[]>()
  for (const artifact of bundle.artifacts) {
    const tab = tabOf(categoryOf(artifact))
    byTab.set(tab, [...(byTab.get(tab) ?? []), artifact])
  }
  return (
    <section data-bundle-panel={bundle.name} aria-label={`Bundle ${bundle.name}`} className="flex flex-col gap-5">
      {bundle.manifestError && <ErrorLine error={bundle.manifestError} kind="manifest" />}
      {selected === null && !bundle.manifestError && (
        <div className="flex flex-col items-start gap-2 rounded-(--radius-3) border border-dashed border-(--gray-a6) p-6">
          <Text size="2" weight="medium">
            This bundle has no artifacts yet.
          </Text>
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
      {selected !== null && <KindTabs bundle={bundle} selected={selected} onSelect={onKind} idFor={idFor} />}
      {[...byTab.entries()].map(([tab, artifacts]) => (
        <div
          key={tab}
          role="tabpanel"
          id={idFor(tab, 'panel')}
          aria-labelledby={idFor(tab, 'tab')}
          hidden={tab !== selected}
          className="flex flex-col"
        >
          <h3 className="sr-only">{`${tabLabel(tab)} ${artifacts.length}`}</h3>
          {tab === 'workflow' ? (
            <WorkflowGroups
              artifacts={artifacts}
              index={index}
              tasksOpen={tasksOpen}
              onToggleTasks={onToggleTasks}
              context={context}
            />
          ) : tab === 'other' ? (
            <OtherFiles artifacts={artifacts} context={context} />
          ) : (
            <ItemList>
              {artifacts.map((artifact) => (
                <ArtifactRow key={itemKey(artifact)} artifact={artifact} context={context} />
              ))}
            </ItemList>
          )}
        </div>
      ))}
    </section>
  )
}

const SHOWN_HITS = 25

const resultsId = (bundle: string): string => `search-results-${bundle}`

/** The hits of a search across the workspace, by bundle and kind; a long group shows its first rows and a button for the rest. */
function SearchResults({
  groups,
  query,
  index,
  context,
}: {
  groups: SearchGroup[]
  query: string
  index: ReferenceIndex
  context: RowContext
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const total = groups.reduce((n, g) => n + g.hits.length, 0)
  if (total === 0) {
    return (
      <Text as="p" size="2" color="gray" className="m-0 py-6">
        Nothing matches “{query.trim()}”.
      </Text>
    )
  }
  const firstOf = new Set<string>()
  return (
    <section aria-label="Search results" className="flex flex-col gap-6">
      <Text size="2" color="gray">
        {`${plural(total, 'result', 'results')} for “${query.trim()}”`}
      </Text>
      {groups.map((group) => {
        const key = `${group.bundle}\0${group.category}`
        const first = !firstOf.has(group.bundle)
        firstOf.add(group.bundle)
        const rows: { artifact: Artifact; tag: Tag; runBy: string[] }[] =
          group.category === 'workflow'
            ? groupWorkflows(
                group.hits.map((h) => h.artifact),
                index,
              ).flatMap((g) =>
                g.rows.map((r) => ({
                  artifact: r.artifact,
                  runBy: r.runBy,
                  tag: g.key === 'macro' ? ('Macro' as const) : g.key === 'task' ? ('Task' as const) : null,
                })),
              )
            : group.hits.map((h) => ({ artifact: h.artifact, tag: null, runBy: [] }))
        const open = expanded.has(key)
        const shown = open ? rows : rows.slice(0, SHOWN_HITS)
        return (
          <div key={key} id={first ? resultsId(group.bundle) : undefined} className="flex scroll-mt-4 flex-col gap-2">
            <h3 className="m-0 flex items-center gap-1.5 text-(length:--font-size-1) font-medium tracking-wide text-(--gray-11) uppercase">
              {`${group.bundle} · ${categoryLabel(group.category)}`}{' '}
              <span className="font-normal normal-case tabular-nums">{rows.length}</span>
            </h3>
            <ItemList>
              {shown.map(({ artifact, tag, runBy }) => (
                <ArtifactRow key={itemKey(artifact)} artifact={artifact} context={context} tag={tag} runBy={runBy} />
              ))}
            </ItemList>
            {rows.length > shown.length && (
              <div>
                <Button
                  size="1"
                  variant="ghost"
                  onClick={() => setExpanded((s) => new Set(s).add(key))}
                >{`Show all ${rows.length}`}</Button>
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}

/** A bundle in the rail: its name, a count, and a dot when something in it is wrong. */
function RailItem({
  bundle,
  selected,
  count,
  muted,
  problems,
  onChoose,
}: {
  bundle: Bundle
  selected: boolean
  count: number
  muted: boolean
  problems: { errors: number; warnings: number }
  onChoose: () => void
}) {
  const said = [
    problems.errors > 0 ? `${problems.errors} can’t load` : null,
    problems.warnings > 0 ? plural(problems.warnings, 'warning', 'warnings') : null,
  ].filter((s) => s !== null)
  return (
    <li>
      <h2 className="m-0 text-(length:--font-size-2) font-normal">
        <button
          type="button"
          data-bundle={bundle.name}
          aria-current={selected ? 'true' : undefined}
          onClick={onChoose}
          title={said.length > 0 ? said.join(' · ') : undefined}
          className={`flex h-8 w-full cursor-pointer items-center gap-2 rounded-(--radius-2) border-0 px-2.5 text-left focus-visible:outline-2 -outline-offset-2 outline-(--focus-8) ${
            selected
              ? 'bg-(--accent-a3) font-medium text-(--accent-12)'
              : `bg-transparent hover:bg-(--gray-a3) ${muted ? 'text-(--gray-9)' : 'text-(--gray-12)'}`
          }`}
        >
          <span className="min-w-0 flex-1 truncate">{bundle.name}</span>{' '}
          {said.length > 0 && (
            <>
              <span
                aria-hidden
                className={`size-2 shrink-0 rounded-full ${problems.errors > 0 ? 'bg-(--red-9)' : 'bg-(--amber-9)'}`}
              />
              <span className="sr-only">{`${said.join(', ')},`}</span>{' '}
            </>
          )}
          <span className="shrink-0 text-(length:--font-size-1) text-(--gray-10) tabular-nums">{count}</span>
        </button>
      </h2>
    </li>
  )
}

/**
 * The workspace's bundles in a rail, bundles with an entry macro first, and the selected one beside it: its kinds as
 * tabs and the rows of the selected kind. With a search, the hits across every bundle and kind take the bundle's place.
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
  /** The bundle shown until the list's state names one; the first bundle when it is null or gone. */
  selectedBundle?: string | null
  /** Pinned workflow levels by workflow path; they override the levels inferred from links. */
  pins?: Map<string, 'macro' | 'task'>
  /** When given, each row the studio can show is a button that calls it. */
  onSelect?: (artifact: Artifact) => void
  /** When given, an empty bundle offers "New workflow" and calls it with the bundle's name. */
  onNewWorkflow?: (bundle: string) => void
  /** The list's state, when the parent keeps it; the list keeps its own without it. */
  listState?: WorkspaceListState
  onListStateChange?: (next: WorkspaceListState) => void
  /** Shows the bundle and tab that hold this artifact and scrolls to it. */
  reveal?: RevealRequest
}) {
  const index = useMemo(() => buildReferenceIndex(workspace, pins), [workspace, pins])
  const problems = useMemo(() => workspaceProblems(workspace), [workspace])
  const ordered = useMemo(() => orderBundles(workspace.bundles, index), [workspace.bundles, index])
  const titles = useMemo(() => {
    const byArtifact = new Map<Artifact, string>()
    for (const bundle of workspace.bundles)
      for (const artifact of bundle.artifacts) byArtifact.set(artifact, artifactTitle(workspace, index, artifact))
    return (artifact: Artifact): string => byArtifact.get(artifact) ?? ''
  }, [workspace, index])
  const [own, setOwn] = useState<WorkspaceListState>(EMPTY_LIST_STATE)
  const state = listState ?? own
  // The latest state, so a reveal handled in an effect builds on what the list shows.
  const latest = useRef(state)
  useEffect(() => {
    latest.current = state
  })
  const change = (next: WorkspaceListState) => {
    latest.current = next
    if (listState === undefined) setOwn(next)
    onListStateChange?.(next)
  }
  const [highlighted, setHighlighted] = useState<{ path: string; seq: number } | null>(null)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (reveal === undefined) return
    const bundle = workspace.bundles.find((b) => b.artifacts.some((a) => a.path === reveal.path))
    const artifact = bundle?.artifacts.find((a) => a.path === reveal.path)
    if (bundle === undefined || artifact === undefined) return
    const current = latest.current
    change({ ...current, query: '', bundle: bundle.name, kind: tabOf(categoryOf(artifact)) })
    setHighlighted({ path: reveal.path, seq: reveal.seq })
    // `change` is rebuilt each render; the reveal is handled once per request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal, workspace.bundles])

  useEffect(() => {
    if (highlighted === null) return
    const item = [...(root.current?.querySelectorAll<HTMLElement>('[data-artifact-path]') ?? [])].find(
      (el) => el.getAttribute('data-artifact-path') === highlighted.path,
    )
    item?.scrollIntoView?.({ block: 'center' })
    const timer = window.setTimeout(() => setHighlighted(null), 2000)
    return () => window.clearTimeout(timer)
  }, [highlighted])

  if (workspace.bundles.length === 0) {
    return (
      <Text size="2" color="gray">
        This workspace has no bundles.
      </Text>
    )
  }

  const named = (name: string | null | undefined): Bundle | undefined =>
    name == null ? undefined : ordered.find((b) => b.name === name)
  const shown = named(state.bundle) ?? named(selectedBundle) ?? ordered[0]
  const searching = state.query.trim() !== ''
  const results = searching ? searchArtifacts(ordered, titles, state.query) : []
  const hitsIn = (bundle: string): number =>
    results.filter((g) => g.bundle === bundle).reduce((n, g) => n + g.hits.length, 0)
  const context: RowContext = { titleOf: titles, onSelect, highlighted: highlighted?.path ?? null }

  return (
    <div ref={root} className="flex items-start gap-6">
      <nav
        aria-label="Bundles"
        className="sticky top-4 flex w-52 shrink-0 flex-col gap-1"
        onKeyDown={(event) => arrowFocus(event, '[data-bundle]', { next: 'ArrowDown', previous: 'ArrowUp' })}
      >
        <Text size="1" color="gray" weight="medium" className="px-2.5 pb-1">
          Bundles
        </Text>
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {ordered.map((bundle) => {
            const mine = problems.items.filter((item) => item.bundle === bundle.name)
            const errors = mine.filter((item) => item.severity === 'error').length
            const hits = hitsIn(bundle.name)
            return (
              <RailItem
                key={bundle.name}
                bundle={bundle}
                selected={!searching && bundle === shown}
                count={searching ? hits : bundle.artifacts.length}
                muted={searching && hits === 0}
                problems={{ errors, warnings: mine.length - errors }}
                onChoose={() => {
                  change({ ...state, bundle: bundle.name })
                  if (searching) document.getElementById(resultsId(bundle.name))?.scrollIntoView?.({ block: 'start' })
                }}
              />
            )
          })}
        </ul>
      </nav>
      <div className="min-w-0 flex-1">
        {searching ? (
          <SearchResults groups={results} query={state.query} index={index} context={context} />
        ) : (
          <BundlePanel
            key={shown.name}
            bundle={shown}
            index={index}
            kind={state.kind}
            onKind={(kind) => change({ ...state, kind })}
            tasksOpen={state.taskGroupsOpen.has(shown.name)}
            onToggleTasks={() => {
              const open = new Set(state.taskGroupsOpen)
              if (!open.delete(shown.name)) open.add(shown.name)
              change({ ...state, taskGroupsOpen: open })
            }}
            context={context}
            onNewWorkflow={onNewWorkflow && shown.manifestError === null ? () => onNewWorkflow(shown.name) : undefined}
          />
        )}
      </div>
    </div>
  )
}
