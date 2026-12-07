import { KIND_RULES } from '@/domain/artifacts/kinds'
import type { ArtifactKind, ArtifactRef } from '@/domain/artifacts/types'
import { findArtifact, type Workspace } from '@/domain/workspace'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { PANEL_TAB_IDS, type PanelTabId } from '@/ui/panelTabs'
import type { StudioView } from '@/workspace/viewStack'

export type { PanelTabId }

const KINDS = Object.keys(KIND_RULES) as ArtifactKind[]
const DEFAULT_KINDS = 'task_template'

/** One view of the stack as the address bar holds it. */
export interface UrlEntry {
  screen: 'workflow' | 'task' | 'template'
  bundle: string
  /** The workflow id, the task template id, or the id of the artifact a template view edits. */
  id: string
  version: string
  /** What a task view looked for; left out for exactly `task_template`. */
  kinds?: ArtifactKind[]
  /** The kind of the artifact a template view edits. */
  kind?: string
  /** The id of the node the view was opened from, in the workflow of the view below. */
  from?: string
  selection?: CanvasSelection
  tab?: PanelTabId
}

export interface StudioUrlState {
  workspace: string | null
  entries: UrlEntry[]
}

const encode = (value: string): string => encodeURIComponent(value)

function selectionText(s: NonNullable<CanvasSelection>): string {
  return `${s.element === 'node' ? 'n' : 'e'}${s.index}.${s.id}`
}

function parseSelection(text: string): NonNullable<CanvasSelection> | null {
  const match = /^([ne])(\d+)\.([\s\S]*)$/.exec(text)
  if (match === null) return null
  return { element: match[1] === 'n' ? 'node' : 'edge', index: Number(match[2]), id: match[3] }
}

function entryText(entry: UrlEntry): string {
  const pairs: [string, string][] = [
    ['b', entry.bundle],
    [entry.screen === 'workflow' ? 'w' : entry.screen === 'template' ? 'art' : 't', entry.id],
  ]
  if (entry.kind !== undefined) pairs.push(['kind', entry.kind])
  if (entry.version !== '') pairs.push(['v', entry.version])
  if (entry.kinds !== undefined && entry.kinds.join(',') !== DEFAULT_KINDS) pairs.push(['k', entry.kinds.join(',')])
  if (entry.from !== undefined) pairs.push(['from', entry.from])
  if (entry.selection) pairs.push(['sel', selectionText(entry.selection)])
  if (entry.tab !== undefined) pairs.push(['tab', entry.tab])
  return pairs.map(([key, value]) => `${key}=${encode(value)}`).join(';')
}

/** The URL for a state: `<pathname>?workspace=<root>#/<entry>/<entry>…`. */
export function formatStudioUrl(state: StudioUrlState, pathname: string): string {
  const search = state.workspace === null ? '' : `?${new URLSearchParams({ workspace: state.workspace }).toString()}`
  const hash = state.entries.length === 0 ? '' : `#/${state.entries.map(entryText).join('/')}`
  return `${pathname}${search}${hash}`
}

/** One entry's text, or null when it is malformed: bad escapes, no bundle, not exactly one of `w` and `t` (or, with neither, `art` with its `kind`), or a bad `sel`. */
function parseEntry(text: string): UrlEntry | null {
  const values = new Map<string, string>()
  for (const pair of text.split(';')) {
    const at = pair.indexOf('=')
    if (at < 0) return null
    try {
      values.set(decodeURIComponent(pair.slice(0, at)), decodeURIComponent(pair.slice(at + 1)))
    } catch {
      // A bad percent escape ends the stack at this entry.
      return null
    }
  }
  const bundle = values.get('b')
  const workflow = values.get('w')
  const task = values.get('t')
  const template = workflow === undefined && task === undefined ? values.get('art') : undefined
  const named = [workflow, task, template].filter((v) => v !== undefined)
  if (bundle === undefined || bundle === '' || named.length !== 1) return null
  const id = workflow ?? task ?? template ?? ''
  if (id === '') return null
  const entry: UrlEntry = {
    screen: workflow !== undefined ? 'workflow' : template !== undefined ? 'template' : 'task',
    bundle,
    id,
    version: values.get('v') ?? '',
  }
  if (template !== undefined) {
    const kind = values.get('kind')
    if (kind === undefined || kind === '') return null
    entry.kind = kind
  }
  const kinds = values
    .get('k')
    ?.split(',')
    .filter((k): k is ArtifactKind => KINDS.includes(k as ArtifactKind))
  if (kinds !== undefined && kinds.length > 0) entry.kinds = kinds
  const from = values.get('from')
  if (from !== undefined && from !== '') entry.from = from
  const sel = values.get('sel')
  if (sel !== undefined) {
    const selection = parseSelection(sel)
    if (selection === null) return null
    entry.selection = selection
  }
  const tab = values.get('tab')
  if (tab !== undefined && (PANEL_TAB_IDS as readonly string[]).includes(tab)) entry.tab = tab as PanelTabId
  return entry
}

/** The state a location holds. It never throws; a malformed entry ends the stack there, and an unknown key is ignored. */
export function parseStudioUrl(loc: { search: string; hash: string }): StudioUrlState {
  const param = new URLSearchParams(loc.search).get('workspace')
  const workspace = param === null || param.trim() === '' ? null : param
  const entries: UrlEntry[] = []
  if (loc.hash.startsWith('#/')) {
    const text = loc.hash.slice(2)
    for (const part of text === '' ? [] : text.split('/')) {
      const entry = parseEntry(part)
      if (entry === null) break
      entries.push(entry)
    }
  }
  return { workspace, entries }
}

/** The address of a stack: its views after the workspace screen. */
export function stackToUrl(stack: readonly StudioView[], workspace: string | null): StudioUrlState {
  const entries: UrlEntry[] = []
  for (const view of stack) {
    if (view.screen === 'workspace') continue
    if (view.screen === 'template') {
      entries.push({
        screen: 'template',
        bundle: view.ref.bundle,
        id: view.ref.id,
        version: view.ref.version,
        kind: view.ref.kind,
      })
      continue
    }
    const common = {
      ...(view.from === undefined ? {} : { from: view.from.nodeId }),
      ...(view.selection ? { selection: view.selection } : {}),
      ...(view.tab === undefined ? {} : { tab: view.tab }),
    }
    if (view.screen === 'workflow') {
      entries.push({
        screen: 'workflow',
        bundle: view.ref.bundle,
        id: view.ref.id,
        version: view.ref.version,
        ...common,
      })
    } else {
      entries.push({
        screen: 'task',
        bundle: view.bundle,
        id: view.templateId,
        version: '',
        ...(view.kinds.join(',') === DEFAULT_KINDS ? {} : { kinds: view.kinds }),
        ...common,
      })
    }
  }
  return { workspace, entries }
}

/** The workflow a task view shows: its template's `workflow_id`, else the template itself. */
function shownBy(ws: Workspace, view: Extract<StudioView, { screen: 'task' }>): ArtifactRef {
  const template = findArtifact(ws, { bundle: view.bundle, kind: 'task_template', id: view.templateId })
  const id = template?.model?.kind === 'task_template' ? template.model.value.workflow_id : null
  return typeof id === 'string' && id !== ''
    ? { bundle: view.bundle, kind: 'workflow', id, version: '' }
    : { bundle: view.bundle, kind: 'task_template', id: view.templateId, version: '' }
}

/**
 * The stack an address names, the workspace screen first. An entry whose artifact is gone is kept, so its view shows the
 * not-found text. A view's origin names the workflow the view below it shows.
 */
export function urlToStack(state: StudioUrlState, ws: Workspace): StudioView[] {
  const stack: StudioView[] = [{ screen: 'workspace' }]
  for (const entry of state.entries) {
    const below = stack[stack.length - 1]
    let workflow: ArtifactRef | null = null
    if (below.screen === 'workflow') workflow = below.ref
    else if (below.screen === 'task') workflow = shownBy(ws, below)
    const rest = {
      ...(entry.from !== undefined && workflow !== null ? { from: { workflow, nodeId: entry.from } } : {}),
      ...(entry.selection ? { selection: entry.selection } : {}),
      ...(entry.tab === undefined ? {} : { tab: entry.tab }),
    }
    if (entry.screen === 'template') {
      stack.push({
        screen: 'template',
        ref: { bundle: entry.bundle, kind: entry.kind ?? '', id: entry.id, version: entry.version },
      })
    } else if (entry.screen === 'workflow') {
      stack.push({
        screen: 'workflow',
        ref: { bundle: entry.bundle, kind: 'workflow', id: entry.id, version: entry.version },
        ...rest,
      })
    } else {
      stack.push({
        screen: 'task',
        bundle: entry.bundle,
        templateId: entry.id,
        kinds: entry.kinds ?? ['task_template'],
        ...rest,
      })
    }
  }
  return stack
}
