import type { ArtifactKind, ArtifactRef } from '@/domain/artifacts/types'
import type { OpenTarget } from '@/domain/drilldown'
import type { CanvasSelection } from '@/canvas/graph/selection'

/** The workflow node a view was opened from. */
export interface ViewOrigin {
  workflow: ArtifactRef
  nodeId: string
}

/** `selection` is what the view had selected, kept for when it is shown again. */
export type StudioView =
  | { screen: 'workspace' }
  | { screen: 'workflow'; ref: ArtifactRef; selection?: CanvasSelection; from?: ViewOrigin }
  | {
      screen: 'task'
      bundle: string
      templateId: string
      /** What was looked for, for the not-found text. */
      kinds: ArtifactKind[]
      selection?: CanvasSelection
      from?: ViewOrigin
    }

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
  const view: StudioView =
    target.screen === 'task'
      ? { screen: 'task', bundle: target.bundle, templateId: target.templateId, kinds: target.kinds }
      : { screen: 'workflow', ref: target.ref }
  return from === null ? view : { ...view, from }
}

/** The stack with the view at `depth` holding `selection`; a depth with no such view, or the workspace, changes nothing. */
export function setSelection(stack: StudioView[], depth: number, selection: CanvasSelection): StudioView[] {
  return stack.map((view, i) => (i === depth && view.screen !== 'workspace' ? { ...view, selection } : view))
}

/** A breadcrumb: `depth` is the stack depth it goes back to, or null for a plain label. */
export interface TrailCrumb {
  label: string
  depth: number | null
}

function bundleOf(view: ArtifactView): string {
  return view.screen === 'task' ? view.bundle : view.ref.bundle
}

function labelOf(view: ArtifactView): string {
  if (view.screen === 'workflow') return view.ref.id
  return view.from === undefined ? view.templateId : `${view.from.nodeId} (${view.templateId})`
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
