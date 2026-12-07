import type { ArtifactKind, ArtifactRef } from '@/domain/artifacts/types'
import type { OpenTarget } from '@/domain/drilldown'
import type { CanvasSelection } from '@/canvas/graph/selection'
import type { PanelTabId } from '@/ui/SidePanel'

/** The workflow node a view was opened from. */
export interface ViewOrigin {
  workflow: ArtifactRef
  nodeId: string
}

/** `selection` is what the view had selected and `tab` the panel tab it showed, kept for when it is shown again. */
export type StudioView =
  | { screen: 'workspace' }
  | { screen: 'workflow'; ref: ArtifactRef; selection?: CanvasSelection; tab?: PanelTabId; from?: ViewOrigin }
  | {
      screen: 'task'
      bundle: string
      templateId: string
      /** What was looked for, for the not-found text. */
      kinds: ArtifactKind[]
      selection?: CanvasSelection
      tab?: PanelTabId
      from?: ViewOrigin
    }
  /** The editor of a task template, step template or render config. */
  | { screen: 'template'; ref: ArtifactRef }

/** A view with a canvas: a workflow or a task. */
export type CanvasView = Exclude<StudioView, { screen: 'workspace' | 'template' }>

/** A view that shows an artifact, as opposed to the workspace screen. */
export type ArtifactView = Exclude<StudioView, { screen: 'workspace' }>

/** The stack with `view` on top. */
export function openView(stack: StudioView[], view: StudioView): StudioView[] {
  return [...stack, view]
}

/** The stack down to and including the view at `depth`; at least its first view stays. */
export function backTo(stack: StudioView[], depth: number): StudioView[] {
  return stack.slice(0, Math.max(0, depth) + 1)
}

/** The view that shows `target`, remembering the node it was opened from. */
export function viewFor(target: OpenTarget, from: ViewOrigin | null): StudioView {
  let view: StudioView
  switch (target.screen) {
    case 'task':
      view = { screen: 'task', bundle: target.bundle, templateId: target.templateId, kinds: target.kinds }
      break
    case 'workflow':
      view = { screen: 'workflow', ref: target.ref }
      break
    case 'template':
      // An editor is not entered from a node, so it has no origin.
      return { screen: 'template', ref: target.ref }
    default:
      return assertNever(target)
  }
  return from === null ? view : { ...view, from }
}

/** Marks a `switch` over a `screen` that must name every case, so a new screen fails to compile there. */
export function assertNever(value: never): never {
  throw new Error(`unhandled screen: ${JSON.stringify(value)}`)
}

/**
 * Names what a view shows, without its place in the stack: two views with the same key show the same thing. The parts
 * of a key are joined with a NUL, which no id contains, so two different views never share a key.
 */
export function viewKey(view: StudioView): string {
  switch (view.screen) {
    case 'workspace':
      return 'workspace'
    case 'task':
      return `task:${view.bundle}\0${view.templateId}`
    case 'workflow':
      return `workflow:${view.ref.bundle}\0${view.ref.kind}\0${view.ref.id}\0${view.ref.version}`
    case 'template':
      return `template:${view.ref.bundle}\0${view.ref.kind}\0${view.ref.id}\0${view.ref.version}`
    default:
      return assertNever(view)
  }
}

/** The stack with the view at `depth` holding `selection`; a depth with no such view, or the workspace, changes nothing. */
export function setSelection(stack: StudioView[], depth: number, selection: CanvasSelection): StudioView[] {
  return setViewState(stack, depth, { selection })
}

/** The stack with the view at `depth` holding the members of `patch`; a depth with no such view, or the workspace, changes nothing. */
export function setViewState(
  stack: StudioView[],
  depth: number,
  patch: { selection?: CanvasSelection; tab?: PanelTabId },
): StudioView[] {
  return stack.map((view, i) => (i === depth && view.screen !== 'workspace' ? { ...view, ...patch } : view))
}

const sameSelection = (a: CanvasSelection, b: CanvasSelection): boolean =>
  a === b || (a !== null && b !== null && a.element === b.element && a.index === b.index && a.id === b.id)

/**
 * The tab to show after `next` replaces the view's selection: the Problems tab stays, so a list of problems can be walked
 * through; otherwise a newly chosen element opens Selection; clearing it goes back to Task in a task view and stays on
 * Selection elsewhere; an unchanged selection keeps the view's tab.
 */
export function tabAfterSelection(view: CanvasView, next: CanvasSelection): PanelTabId | undefined {
  if (sameSelection(view.selection ?? null, next) || view.tab === 'problems') return view.tab
  if (next !== null) return 'selection'
  return view.screen === 'task' ? 'task' : 'selection'
}

/** A breadcrumb: `depth` is the stack depth it goes back to, or null for a plain label. */
export interface TrailCrumb {
  label: string
  depth: number | null
}

function bundleOf(view: ArtifactView): string {
  switch (view.screen) {
    case 'task':
      return view.bundle
    case 'workflow':
    case 'template':
      return view.ref.bundle
    default:
      return assertNever(view)
  }
}

function labelOf(view: ArtifactView): string {
  switch (view.screen) {
    case 'workflow':
    case 'template':
      return view.ref.id
    case 'task':
      return view.from === undefined ? view.templateId : `${view.from.nodeId} (${view.templateId})`
    default:
      return assertNever(view)
  }
}

/**
 * The crumbs for a stack: the first view's bundle, which goes back to the workspace screen; then for each view the node
 * it was opened from (a workflow only), a label when the bundle changes, and the view itself.
 */
export function breadcrumbTrail(stack: StudioView[]): TrailCrumb[] {
  const first = stack[1]
  if (first === undefined || first.screen === 'workspace') return []
  const crumbs: TrailCrumb[] = [{ label: bundleOf(first), depth: 0 }]
  let previous: string | null = null
  stack.forEach((view, depth) => {
    if (view.screen === 'workspace') return
    const bundle = bundleOf(view)
    if (view.screen === 'workflow' && view.from !== undefined) {
      crumbs.push({ label: view.from.nodeId, depth: depth - 1 })
    }
    if (previous !== null && bundle !== previous) crumbs.push({ label: bundle, depth: null })
    crumbs.push({ label: labelOf(view), depth })
    previous = bundle
  })
  return crumbs
}
