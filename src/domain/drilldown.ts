import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact, ArtifactKind, ArtifactRef, LoadError } from '@/domain/artifacts/types'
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
  return artifact.loadError === null ? '' : loadErrorMessage(artifact.loadError)
}

/** `loadErrorText` for the error itself. */
function loadErrorMessage(error: LoadError): string {
  if (error.line === undefined || error.message.includes(`line ${error.line}`)) return error.message
  return `${error.message} (line ${error.line}${error.column === undefined ? '' : `, column ${error.column}`})`
}

const PARSER_PHRASES: Record<string, string> = {
  InvalidSymbol: 'a character is out of place',
  InvalidNumberFormat: 'a number is written wrongly',
  PropertyNameExpected: 'a property name is missing',
  ValueExpected: 'a value is missing',
  ColonExpected: 'a colon is missing',
  CommaExpected: 'a comma is missing',
  CloseBraceExpected: 'a closing brace is missing',
  CloseBracketExpected: 'a closing bracket is missing',
  EndOfFileExpected: 'there is extra text after the end',
  InvalidCommentToken: 'comments are not allowed',
  UnexpectedEndOfComment: 'a comment never ends',
  UnexpectedEndOfString: 'a string never ends',
  UnexpectedEndOfNumber: 'a number ends too soon',
  InvalidUnicode: 'a unicode escape is wrong',
  InvalidEscapeCharacter: 'a string has an unknown escape',
  InvalidCharacter: 'a string holds a character that must be escaped',
}

const READ_BUT_INVALID: LoadError['code'][] = [
  'invalid_artifact',
  'invalid_row',
  'duplicate_row',
  'invalid_layout',
  'format_config_invalid',
]

/**
 * A load error as one sentence for people, and its raw text as the detail (`loadErrorText`'s text). `kind` names what
 * the file should have been, for a file that was read but isn't valid; without it the sentence says "artifact".
 */
export function plainLoadError(error: LoadError, kind?: string): { summary: string; detail: string } {
  const detail = loadErrorMessage(error)
  const at =
    error.line === undefined
      ? ''
      : ` (line ${error.line}${error.column === undefined ? '' : `, column ${error.column}`})`
  switch (error.code) {
    case 'invalid_json': {
      // An error not built by the loader names its code only in the message.
      const reported = error.parser ?? error.message
      const code = Object.keys(PARSER_PHRASES).find((name) => reported.includes(name))
      const phrase = code === undefined ? '' : `: ${PARSER_PHRASES[code]}`
      return { summary: `This file isn’t valid JSON${phrase}${at}.`, detail }
    }
    case 'duplicate_key': {
      const key = /"([^"]*)"/.exec(error.parser ?? error.message)?.[1]
      return { summary: `This file repeats a key${key === undefined ? '' : `: “${key}”`}${at}.`, detail }
    }
    case 'not_found':
      return { summary: 'The file is missing.', detail }
    case 'permission_denied':
      return { summary: 'The studio isn’t allowed to read this file.', detail }
    case 'not_utf8':
      return { summary: 'This file isn’t UTF-8 text.', detail }
    default:
      if (READ_BUT_INVALID.includes(error.code)) {
        const label = kind === undefined ? 'artifact' : kindLabel(kind)
        return { summary: `This file isn’t a valid ${label}: ${error.message.replace(/\.$/, '')}.`, detail }
      }
      return { summary: 'This file couldn’t be read.', detail }
  }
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
  | {
      state: 'resolved'
      artifact: Artifact
      open: OpenTarget | null
      openLabel: string | null
      /** What the id itself opens: a workflow on its canvas; a task template, step template or render config in its editor. */
      idOpen: OpenTarget | null
    }
  | { state: 'broken'; artifact: Artifact }
  | { state: 'missing'; message: string; bundleMissing: boolean }

function resolvedState(reference: Reference, artifact: Artifact): LinkState {
  const { ref } = artifact
  const editable =
    ref.kind === 'task_template' ||
    ref.kind === 'subtask_template' ||
    (artifact.model?.kind === 'generic_template' && artifact.model.shape === 'render_config')
  const idOpen: OpenTarget | null =
    ref.kind === 'workflow' ? { screen: 'workflow', ref } : editable ? { screen: 'template', ref } : null
  if (ref.kind === 'workflow') {
    const crossBundle = ref.bundle !== reference.from.bundle
    const openLabel = !crossBundle
      ? 'Open workflow'
      : reference.from.bundle === HOST_BUNDLE
        ? 'Open the agency side'
        : `Open workflow in ${ref.bundle}`
    return { state: 'resolved', artifact, open: { screen: 'workflow', ref }, openLabel, idOpen }
  }
  if (ref.kind === 'task_template') {
    return { state: 'resolved', artifact, open: taskTarget(ref.bundle, ref.id), openLabel: 'Open task', idOpen }
  }
  return { state: 'resolved', artifact, open: null, openLabel: null, idOpen }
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
 * Limitation: a dangling TASK in a workflow whose level isn't `task` is treated as a task. A hand-made step workflow that
 * no task template runs and that isn't pinned reads `macro`, so its dangling node offers "Open task".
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

export interface StepJump {
  open: Extract<OpenTarget, { screen: 'workflow' }>
  targetId: string
  crossBundle: boolean
}

/** The workflow a step template links to: its first loaded workflow reference, in pointer order; null when it links none. */
export function stepJump(ws: Workspace, index: ReferenceIndex, step: Artifact): StepJump | null {
  for (const reference of index.outgoing(step.ref)) {
    const link = linkState(ws, reference)
    if (link.state === 'resolved' && link.open?.screen === 'workflow') {
      return {
        open: link.open,
        targetId: reference.targetId,
        crossBundle: link.open.ref.bundle !== step.ref.bundle,
      }
    }
  }
  return null
}
