import type { Artifact } from '@/domain/artifacts/types'
import type { ReferenceIndex } from '@/domain/references'
import type { Bundle } from '@/domain/workspace'
import type { KindTab } from '@/workspace/artifactKinds'

export type WorkflowGroupKey = 'macro' | 'task' | 'other'

export interface WorkflowRow {
  artifact: Artifact
  /** Ids of the task templates whose `/workflow_id` resolves to this workflow, in index order; `[]` outside the task group. */
  runBy: string[]
  /** Why the row is in "Other workflows"; null in the other groups and for load errors (the item already shows the error). */
  reason: string | null
}

export interface WorkflowGroup {
  key: WorkflowGroupKey
  title: 'Macro workflows' | 'Task workflows' | 'Other workflows'
  rows: WorkflowRow[]
}

const TITLES: Record<WorkflowGroupKey, WorkflowGroup['title']> = {
  macro: 'Macro workflows',
  task: 'Task workflows',
  other: 'Other workflows',
}
const ORDER: WorkflowGroupKey[] = ['macro', 'task', 'other']

function rowOf(artifact: Artifact, index: ReferenceIndex): { key: WorkflowGroupKey; row: WorkflowRow } {
  if (artifact.loadError || !artifact.model) return { key: 'other', row: { artifact, runBy: [], reason: null } }
  const { level, reasons } = index.levelOf(artifact.ref)
  switch (level) {
    case 'macro':
      return { key: 'macro', row: { artifact, runBy: [], reason: null } }
    case 'task': {
      const runBy = [...new Set(index.taskTemplatesOf(artifact.ref).map((t) => t.id))]
      return { key: 'task', row: { artifact, runBy, reason: null } }
    }
    case 'conflict':
      return {
        key: 'other',
        row: { artifact, runBy: [], reason: `Its level is ambiguous: ${reasons.join('; ')}` },
      }
    case 'unknown':
      return { key: 'other', row: { artifact, runBy: [], reason: "Its level can't be told from its links." } }
  }
}

/** Non-empty groups in the order macro, task, other; rows keep the order of `workflows` (manifest order). */
export function groupWorkflows(workflows: readonly Artifact[], index: ReferenceIndex): WorkflowGroup[] {
  const rows: Record<WorkflowGroupKey, WorkflowRow[]> = { macro: [], task: [], other: [] }
  for (const artifact of workflows) {
    const { key, row } = rowOf(artifact, index)
    rows[key].push(row)
  }
  return ORDER.filter((key) => rows[key].length > 0).map((key) => ({ key, title: TITLES[key], rows: rows[key] }))
}

/** The first segment of the manifest path, the process the workflow belongs to; empty for a file at the bundle's root. */
export function processFolder(artifact: Artifact): string {
  const at = artifact.rowPath.indexOf('/')
  return at < 0 ? '' : artifact.rowPath.slice(0, at)
}

export interface FolderGroup {
  folder: string
  rows: WorkflowRow[]
}

/** `rows` by process folder, the folder with the most rows first and ties in the order folders first appear. */
export function macroFolders(rows: readonly WorkflowRow[]): FolderGroup[] {
  const folders = new Map<string, WorkflowRow[]>()
  for (const row of rows) {
    const folder = processFolder(row.artifact)
    folders.set(folder, [...(folders.get(folder) ?? []), row])
  }
  return [...folders.entries()]
    .map(([folder, list], appeared) => ({ folder, rows: list, appeared }))
    .sort((a, b) => b.rows.length - a.rows.length || a.appeared - b.appeared)
    .map(({ folder, rows: list }) => ({ folder, rows: list }))
}

/** The workflow's `name`, or an empty string when it has none or didn't load. */
export function workflowName(artifact: Artifact): string {
  const name = artifact.model?.kind === 'workflow' ? artifact.model.value.name : null
  return typeof name === 'string' ? name : ''
}

/** The rows whose id, name or process folder holds every word of `query`, ignoring case; all rows for a blank query. */
export function filterWorkflows(rows: readonly WorkflowRow[], query: string): WorkflowRow[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== '')
  if (words.length === 0) return [...rows]
  return rows.filter(({ artifact }) => {
    const text = `${artifact.ref.id}\n${workflowName(artifact)}\n${processFolder(artifact)}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

/** Whether some workflow of the bundle is macro level and no other bundle links to it: a flow that starts here. */
export function hasEntryMacro(bundle: Bundle, index: ReferenceIndex): boolean {
  return bundle.artifacts.some(
    (artifact) =>
      artifact.ref.kind === 'workflow' &&
      index.levelOf(artifact.ref).level === 'macro' &&
      !index.incoming(artifact.ref).some((reference) => reference.from.bundle !== bundle.name),
  )
}

const byName = (a: Bundle, b: Bundle): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)

/** The bundles with an entry macro first, then the rest; each group sorted by name. `bundles` is left as it is. */
export function orderBundles(bundles: readonly Bundle[], index: ReferenceIndex): Bundle[] {
  const entry = bundles.filter((bundle) => hasEntryMacro(bundle, index)).sort(byName)
  const rest = bundles.filter((bundle) => !hasEntryMacro(bundle, index)).sort(byName)
  return [...entry, ...rest]
}

/**
 * What the workspace screen's list keeps while an artifact is open: the search text, the bundles whose task workflows
 * are shown, the bundle and kind tab shown, the Artifacts or Plugins tab, and how far the page was scrolled.
 */
export interface WorkspaceListState {
  query: string
  taskGroupsOpen: ReadonlySet<string>
  bundle?: string
  kind?: KindTab
  tab?: 'artifacts' | 'plugins'
  scrollY?: number
}
