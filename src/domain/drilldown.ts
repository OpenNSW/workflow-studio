import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact, ArtifactKind, ArtifactRef } from '@/domain/artifacts/types'
import type { Reference, ReferenceIndex } from '@/domain/references'
import { findArtifact, type Workspace } from '@/domain/workspace'

/** The bundle TNSW loads (docs/domain.md §1.1). */
export const HOST_BUNDLE = 'tnsw'

export type OpenTarget =
  /** `kinds` is what was looked for, for the not-found text. */
  | { screen: 'task'; bundle: string; templateId: string; kinds: ArtifactKind[] }
  | { screen: 'workflow'; ref: ArtifactRef }
  /** The editor of the task template, step template or render config `ref` names. */
  | { screen: 'template'; ref: ArtifactRef }

export const KIND_LABELS: Record<ArtifactKind, string> = {
  task_template: 'task template',
  subtask_template: 'step template',
  workflow: 'workflow',
  generic_template: 'template',
  static_data: 'static data',
  html_template: 'HTML template',
}

/** The target that opens a task: the template `templateId` in `bundle`, looked for among `kinds`. */
export function taskTarget(
  bundle: string,
  templateId: string,
  kinds: ArtifactKind[] = ['task_template'],
): Extract<OpenTarget, { screen: 'task' }> {
  return { screen: 'task', bundle, templateId, kinds }
}

function kindLabel(kind: string): string {
  return Object.hasOwn(KIND_LABELS, kind) ? KIND_LABELS[kind as ArtifactKind] : kind
}

/**
 * The message of an artifact's load error, followed by its line and column when the error has them and the message
 * doesn't already name the line; empty without an error.
 */
export function loadErrorText(artifact: Artifact): string {
  const error = artifact.loadError
  if (error === null) return ''
  if (error.line === undefined || error.message.includes(`line ${error.line}`)) return error.message
  return `${error.message} (line ${error.line}${error.column === undefined ? '' : `, column ${error.column}`})`
}

/**
 * Why nothing was found: `not found: task template or step template X in bundle B`, or, when the bundle isn't loaded,
 * `not found: workflow X: bundle B is not in the workspace`, or, when the link names no usable bundle,
 * `not found: workflow X: no bundle is named`.
 */
export function notFoundMessage(ws: Workspace, kinds: readonly string[], id: string, bundle: string | null): string {
  const what = `not found: ${kinds.map(kindLabel).join(' or ')} ${id}`
  if (bundle === null) return `${what}: no bundle is named`
  if (!ws.bundles.some((b) => b.name === bundle)) return `${what}: bundle ${bundle} is not in the workspace`
  return `${what} in bundle ${bundle}`
}

/**
 * The artifact a reference points at: `reference.target` when the index resolved it, else the artifact that failed to
 * load with that bundle, id and one of `targetKinds` (in order), the unversioned row preferred.
 */
export function targetOf(ws: Workspace, reference: Reference): Artifact | undefined {
  if (reference.target) {
    const found = findArtifact(ws, reference.target)
    if (found) return found
  }
  const bundle = ws.bundles.find((b) => b.name === reference.targetBundle)
  if (bundle === undefined) return undefined
  for (const kind of reference.targetKinds) {
    const broken = bundle.artifacts.filter(
      (a) => a.loadError !== null && a.ref.kind === kind && a.ref.id === reference.targetId,
    )
    const found = broken.find((a) => a.ref.version === '') ?? broken[0]
    if (found) return found
  }
  return undefined
}

export type LinkState =
  | { state: 'resolved'; artifact: Artifact; open: OpenTarget | null; openLabel: string | null }
  | { state: 'broken'; artifact: Artifact }
  | { state: 'missing'; message: string; bundleMissing: boolean }

function resolvedState(reference: Reference, artifact: Artifact): LinkState {
  const { ref } = artifact
  if (ref.kind === 'workflow') {
    const crossBundle = ref.bundle !== reference.from.bundle
    const openLabel = !crossBundle
      ? 'Open workflow'
      : reference.from.bundle === HOST_BUNDLE
        ? 'Open the agency side'
        : `Open workflow in ${ref.bundle}`
    return { state: 'resolved', artifact, open: { screen: 'workflow', ref }, openLabel }
  }
  if (ref.kind === 'task_template') {
    return { state: 'resolved', artifact, open: taskTarget(ref.bundle, ref.id), openLabel: 'Open task' }
  }
  return { state: 'resolved', artifact, open: null, openLabel: null }
}

/** Whether a reference's target is loaded, failed to load, or isn't in the workspace. */
export function linkState(ws: Workspace, reference: Reference): LinkState {
  const artifact = targetOf(ws, reference)
  if (artifact === undefined) {
    const bundle = reference.targetBundle
    return {
      state: 'missing',
      message: notFoundMessage(ws, reference.targetKinds, reference.targetId, bundle),
      bundleMissing: bundle === null || !ws.bundles.some((b) => b.name === bundle),
    }
  }
  return artifact.loadError ? { state: 'broken', artifact } : resolvedState(reference, artifact)
}

/** The outgoing reference of `from` that holds `pointer`. */
export function referenceAt(index: ReferenceIndex, from: ArtifactRef, pointer: string): Reference | undefined {
  return index.outgoing(from).find((r) => r.pointers.includes(pointer))
}

/**
 * Splits references by the field that holds them: each pointer goes to the deepest field whose pointer equals it or is
 * a segment prefix of it. A reference is listed once per field; one with no matching pointer goes to `other`.
 */
export function assignFieldReferences(
  references: readonly Reference[],
  fieldPointers: readonly string[],
): { byField: Map<string, Reference[]>; other: Reference[] } {
  const byField = new Map<string, Reference[]>()
  const other: Reference[] = []
  for (const reference of references) {
    const fields = new Set<string>()
    for (const pointer of reference.pointers) {
      let deepest: string | undefined
      for (const field of fieldPointers) {
        const holds = pointer === field || pointer.startsWith(`${field}/`)
        if (holds && (deepest === undefined || field.length > deepest.length)) deepest = field
      }
      if (deepest !== undefined) fields.add(deepest)
    }
    if (fields.size === 0) other.push(reference)
    for (const field of fields) byField.set(field, [...(byField.get(field) ?? []), reference])
  }
  return { byField, other }
}

/**
 * What a TASK node's template is when it names nothing in the workspace: a step template in a task-level workflow, a
 * task template anywhere else.
 */
export function danglingTemplateKind(
  index: ReferenceIndex,
  workflow: ArtifactRef,
): 'task_template' | 'subtask_template' {
  return index.levelOf(workflow).level === 'task' ? 'subtask_template' : 'task_template'
}

export type NodeDrill =
  /** Always openable, even when the template is missing or failed to load. */
  | { kind: 'task'; reference: Reference; open: OpenTarget }
  /** `step` is null when the step template isn't in the workspace, and may carry a load error. */
  | { kind: 'step'; reference: Reference; step: Artifact | null }
  /** `open` is null only when the workflow isn't in the workspace. */
  | { kind: 'workflow'; reference: Reference; open: OpenTarget | null }
  | { kind: 'runtime' }
  | { kind: 'none' }

/**
 * What a workflow node leads to, from the kind of the artifact its `task_template_id` names.
 *
 * Limitation: a dangling TASK in a workflow whose level isn't `task` is read as a task. A hand-made task-level
 * workflow that no task template runs, and whose only TASK dangles, has level `unknown`, so its node offers "Open task".
 */
export function nodeDrill(ws: Workspace, index: ReferenceIndex, workflow: Artifact, nodeIndex: number): NodeDrill {
  if (workflow.model?.kind !== 'workflow') return { kind: 'none' }
  const node = workflow.model.value.nodes[nodeIndex]
  if (node === undefined) return { kind: 'none' }
  const reference = referenceAt(index, workflow.ref, `/nodes/${nodeIndex}/task_template_id`)

  if (node.type === 'SPLIT_TASK') {
    if (reference) {
      const target = targetOf(ws, reference)
      return { kind: 'workflow', reference, open: target ? { screen: 'workflow', ref: target.ref } : null }
    }
    return isJsonObject(node.split_task) && node.split_task.mode === 'DIFFERENT_TEMPLATES'
      ? { kind: 'runtime' }
      : { kind: 'none' }
  }
  if (node.type !== 'TASK' || reference === undefined) return { kind: 'none' }

  const target = targetOf(ws, reference)
  if (target?.ref.kind === 'subtask_template') return { kind: 'step', reference, step: target }
  if (target === undefined && danglingTemplateKind(index, workflow.ref) === 'subtask_template') {
    return { kind: 'step', reference, step: null }
  }
  if (target !== undefined && target.ref.kind !== 'task_template') return { kind: 'none' }
  return {
    kind: 'task',
    reference,
    open: taskTarget(
      reference.targetBundle ?? workflow.ref.bundle,
      reference.targetId,
      target ? ['task_template'] : reference.targetKinds,
    ),
  }
}

/** The references from task templates that run `workflow` as their `workflow_id`. */
export function usedBy(index: ReferenceIndex, workflow: ArtifactRef): Reference[] {
  return index.incoming(workflow).filter((r) => r.from.kind === 'task_template' && r.pointer === '/workflow_id')
}
