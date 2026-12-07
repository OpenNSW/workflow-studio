import type { Artifact } from '@/domain/artifacts/types'
import type { Bundle } from '@/domain/workspace'
import { processFolder } from '@/workspace/workflowGroups'

/**
 * What the workspace list sorts an artifact under. A generic template is sorted by its shape, because a render config
 * or a form opens in the studio and a Markdown template doesn't. A kind the studio doesn't know keeps its own name.
 */
export type Category =
  | 'workflow'
  | 'task_template'
  | 'subtask_template'
  | 'render_config'
  | 'form'
  | 'markdown'
  | 'notification'
  | 'other_template'
  | 'static_data'
  | 'html_template'
  | 'invalid'
  | `custom:${string}`

/** A tab of a bundle: one per kind the studio opens, and one for every other file. */
export type KindTab = 'workflow' | 'task_template' | 'subtask_template' | 'render_config' | 'form' | 'other'

const TAB_ORDER: readonly KindTab[] = [
  'workflow',
  'task_template',
  'subtask_template',
  'render_config',
  'form',
  'other',
]

const CATEGORY_ORDER: readonly Category[] = [
  'workflow',
  'task_template',
  'subtask_template',
  'render_config',
  'form',
  'markdown',
  'notification',
  'other_template',
  'static_data',
  'html_template',
]

const LABELS: Record<Exclude<Category, `custom:${string}`>, string> = {
  workflow: 'Workflows',
  task_template: 'Task templates',
  subtask_template: 'Step templates',
  render_config: 'Render configs',
  form: 'Forms',
  markdown: 'Markdown templates',
  notification: 'Notification templates',
  other_template: 'Other templates',
  static_data: 'Static data',
  html_template: 'HTML templates',
  invalid: 'Invalid rows',
}

/** The category of an artifact; a generic template that didn't load is an "other template", its shape unknown. */
export function categoryOf(artifact: Artifact): Category {
  const { kind } = artifact.ref
  switch (kind) {
    case '':
      return 'invalid'
    case 'workflow':
    case 'task_template':
    case 'subtask_template':
    case 'static_data':
    case 'html_template':
      return kind
    case 'generic_template': {
      const model = artifact.model
      if (model?.kind !== 'generic_template') return 'other_template'
      return model.shape === 'unknown' ? 'other_template' : model.shape
    }
    default:
      return `custom:${kind}`
  }
}

/** The plural name the list gives a category, such as "Step templates"; a kind the studio doesn't know keeps its name. */
export function categoryLabel(category: Category): string {
  return category.startsWith('custom:') ? category.slice('custom:'.length) : LABELS[category as keyof typeof LABELS]
}

export function tabOf(category: Category): KindTab {
  switch (category) {
    case 'workflow':
    case 'task_template':
    case 'subtask_template':
    case 'render_config':
    case 'form':
      return category
    default:
      return 'other'
  }
}

export function tabLabel(tab: KindTab): string {
  return tab === 'other' ? 'Other files' : categoryLabel(tab)
}

/** Whether the studio has a screen for the artifact: a workflow, a task, a step template, a render config or a form. */
export function isOpenable(artifact: Artifact): boolean {
  return tabOf(categoryOf(artifact)) !== 'other'
}

/** Why a row of this category doesn't open, in one sentence. */
export function notOpenableReason(category: Category): string {
  switch (category) {
    case 'markdown':
      return 'Shown in the preview of the render configs that use it.'
    case 'invalid':
      return 'This manifest row has no id or kind, so TNSW skips it.'
    default:
      return 'The studio lists this file but has no screen for it.'
  }
}

const rank = (category: Category): number => {
  const i = CATEGORY_ORDER.indexOf(category)
  if (i !== -1) return i
  return category === 'invalid' ? CATEGORY_ORDER.length + 1 : CATEGORY_ORDER.length
}

const byCategory = (a: Category, b: Category): number => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0)

export interface CategoryGroup {
  category: Category
  artifacts: Artifact[]
}

/** The artifacts by category, in the list's order: the kinds that open, then the others, a custom kind by name, invalid rows last. */
export function groupByCategory(artifacts: readonly Artifact[]): CategoryGroup[] {
  const groups = new Map<Category, Artifact[]>()
  for (const artifact of artifacts) {
    const category = categoryOf(artifact)
    groups.set(category, [...(groups.get(category) ?? []), artifact])
  }
  return [...groups.entries()]
    .sort(([a], [b]) => byCategory(a, b))
    .map(([category, list]) => ({ category, artifacts: list }))
}

export interface TabCount {
  tab: KindTab
  count: number
}

/** The bundle's non-empty tabs, in order, with how many artifacts each holds. */
export function tabsOf(bundle: Bundle): TabCount[] {
  const counts = new Map<KindTab, number>()
  for (const artifact of bundle.artifacts) {
    const tab = tabOf(categoryOf(artifact))
    counts.set(tab, (counts.get(tab) ?? 0) + 1)
  }
  return TAB_ORDER.filter((tab) => counts.has(tab)).map((tab) => ({ tab, count: counts.get(tab)! }))
}

/** The tab a bundle shows: the one asked for when the bundle has it, else its first. Null for an empty bundle. */
export function shownTab(bundle: Bundle, wanted: KindTab | undefined): KindTab | null {
  const tabs = tabsOf(bundle)
  if (wanted !== undefined && tabs.some((t) => t.tab === wanted)) return wanted
  return tabs[0]?.tab ?? null
}

export interface SearchHit {
  artifact: Artifact
  title: string
}

export interface SearchGroup {
  bundle: string
  category: Category
  hits: SearchHit[]
}

/**
 * The artifacts whose id, title or process folder holds every word of `query`, ignoring case, grouped by bundle (in the
 * order given) and then by category. Empty for a blank query.
 */
export function searchArtifacts(
  bundles: readonly Bundle[],
  titleOf: (artifact: Artifact) => string,
  query: string,
): SearchGroup[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== '')
  if (words.length === 0) return []
  const groups: SearchGroup[] = []
  for (const bundle of bundles) {
    const hits: SearchHit[] = []
    for (const artifact of bundle.artifacts) {
      const title = titleOf(artifact)
      const text = `${artifact.ref.id}\n${title}\n${processFolder(artifact)}`.toLowerCase()
      if (words.every((word) => text.includes(word))) hits.push({ artifact, title })
    }
    const byCat = new Map<Category, SearchHit[]>()
    for (const hit of hits) {
      const category = categoryOf(hit.artifact)
      byCat.set(category, [...(byCat.get(category) ?? []), hit])
    }
    for (const [category, list] of [...byCat.entries()].sort(([a], [b]) => byCategory(a, b))) {
      groups.push({ bundle: bundle.name, category, hits: list })
    }
  }
  return groups
}
