import { isJsonObject } from '@/domain/artifacts/parse'
import type { ArtifactRef } from '@/domain/artifacts/types'
import type { JsonValue } from '@/domain/json/parse'
import { findEntry } from '@/domain/plugins/catalogue'
import type { ReferenceIndex } from '@/domain/references'
import { CORE_PROJECTORS, TASK_STATES } from '@/domain/render/vocabulary'
import type { Raw, RenderSummary, SectionSummary, StateSummary } from '@/domain/renderSummary'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { compareGoStrings } from '@/shared/goStrings'

export interface PreviewHandle {
  command: string
  label: string
  element: string | null
}

export interface PreviewSection {
  key: string
  title: string | null
  projector: string | null
  templateId: string | null
  dataKey: string | null
  /** The data key the section waits for (`visibleWhen.requireDataKey`). */
  needsDataKey: string | null
  /** The claim the section waits for (`visibleWhen.requireClaim`). */
  needsClaim: string | null
  handles: PreviewHandle[]
}

export type RenderPreview = { ok: true; sections: PreviewSection[] } | { ok: false; message: string }

const isRaw = (v: object): v is Raw => 'raw' in v
const text = (v: JsonValue | undefined): string | null => (typeof v === 'string' ? v : null)

/** `strings.EqualFold` for the simple case: Go folds Unicode case, `toLowerCase` agrees for state names. */
const equalFold = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

function isVisible(section: SectionSummary, state: string): boolean {
  const when = section.visibleWhen
  if (when === null || isRaw(when)) return true
  if (!Array.isArray(when.states) || when.states.length === 0) return true
  return when.states.some((s) => typeof s === 'string' && equalFold(s, state))
}

function needs(section: SectionSummary, member: 'requireDataKey' | 'requireClaim'): string | null {
  const when = section.visibleWhen
  return when === null || isRaw(when) ? null : text(when[member])
}

/** The state's own entry; a Go map lookup, so the key matches exactly. */
function stateOf(states: RenderSummary['states'], state: string): StateSummary | null {
  if (states === null || isRaw(states)) return null
  return states.find((s) => s.name === state) ?? null
}

function legalCommands(state: StateSummary | null): Set<string> {
  const out = new Set<string>()
  if (state === null || state.actions === null || isRaw(state.actions)) return out
  for (const action of state.actions) {
    if (!isRaw(action) && typeof action.command === 'string') out.add(action.command)
  }
  return out
}

/** The layout list a state's `order` names, or an error as core words it. Undefined when the state has no `order`. */
function resolveLayout(
  summary: RenderSummary,
  state: StateSummary | null,
): { keys: string[] } | { message: string } | null {
  const order = state?.order
  if (order === undefined) return null
  if (Array.isArray(order)) {
    return { message: 'order must be a {"$ref": "#/layouts/<name>"}, not a list of section keys' }
  }
  if (!isJsonObject(order) || typeof order.$ref !== 'string') {
    return { message: 'order must be a {"$ref": "#/layouts/<name>"}' }
  }
  const prefix = '#/layouts/'
  if (!order.$ref.startsWith(prefix)) return { message: `unsupported layout reference ${order.$ref}` }
  const name = order.$ref.slice(prefix.length)
  const layouts = summary.other.find(([key]) => key === 'layouts')?.[1]
  const list = isJsonObject(layouts) && Object.hasOwn(layouts, name) ? layouts[name] : undefined
  if (list === undefined) return { message: `layout ${name} is not defined` }
  if (!Array.isArray(list)) return { message: `layout ${name} is not a list` }
  return { keys: list.filter((k): k is string => typeof k === 'string') }
}

function previewSection(section: SectionSummary, legal: ReadonlySet<string>): PreviewSection {
  const handles: PreviewHandle[] = []
  if (section.handles !== null && !isRaw(section.handles)) {
    for (const handle of section.handles) {
      if (isRaw(handle) || typeof handle.command !== 'string' || !legal.has(handle.command)) continue
      handles.push({ command: handle.command, label: text(handle.label) ?? '', element: text(handle.element) })
    }
  }
  return {
    key: section.key,
    title: text(section.title),
    projector: text(section.projector),
    templateId: text(section.templateId),
    dataKey: text(section.dataKey),
    needsDataKey: needs(section, 'requireDataKey'),
    needsClaim: needs(section, 'requireClaim'),
    handles,
  }
}

/**
 * What core's zoneview renderer shows for `state`. Raw shapes count as absent, which is how Go decodes them, and are
 * flagged by the editor.
 * - Visible: no `visibleWhen`, or empty `states`, or `state` matches case-insensitively.
 * - `requireDataKey` and `requireClaim` sections are kept, with the condition named.
 * - Order: the layout's keys (`states[state].order`), with unknown and repeated keys skipped, then the rest by
 *   `compareGoStrings`.
 * - A bad `$ref` or an undefined layout gives `ok: false` with core's message.
 * - Handles are kept only when their command is in `states[state].actions`, where `state` is an exact key.
 */
export function previewRenderState(summary: RenderSummary, state: string): RenderPreview {
  const entry = stateOf(summary.states, state)
  const layout = resolveLayout(summary, entry)
  if (layout !== null && 'message' in layout) {
    return { ok: false, message: `core fails to render this state: ${layout.message}` }
  }
  const sections = summary.sections === null || isRaw(summary.sections) ? [] : summary.sections
  const visible = new Map(sections.filter((s) => isVisible(s, state)).map((s) => [s.key, s]))
  const ordered: SectionSummary[] = []
  for (const key of layout?.keys ?? []) {
    const found = visible.get(key)
    if (found !== undefined && !ordered.includes(found)) ordered.push(found)
  }
  const rest = [...visible.values()].filter((s) => !ordered.includes(s)).sort((a, b) => compareGoStrings(a.key, b.key))
  const legal = legalCommands(entry)
  return { ok: true, sections: [...ordered, ...rest].map((s) => previewSection(s, legal)) }
}

/**
 * The states worth previewing: those where at least one section shows, and those core fails to render, so the failure
 * stays in sight. Keeps the order of `states`.
 */
export function previewStates(summary: RenderSummary, states: readonly string[]): string[] {
  return states.filter((state) => {
    const preview = previewRenderState(summary, state)
    return !preview.ok || preview.sections.length > 0
  })
}

/** `CORE_PROJECTORS`, then the other projectors the workspace's render configs use, sorted. */
export function projectorChoices(ws: Workspace): string[] {
  const others = new Set<string>()
  for (const bundle of ws.bundles) {
    for (const artifact of bundle.artifacts) {
      const model = artifact.model
      if (model?.kind !== 'generic_template' || model.shape !== 'render_config' || !isJsonObject(model.value)) continue
      const sections = model.value.sections
      if (!isJsonObject(sections)) continue
      for (const section of Object.values(sections)) {
        const projector = isJsonObject(section) ? section.projector : undefined
        if (typeof projector === 'string' && !(CORE_PROJECTORS as readonly string[]).includes(projector)) {
          others.add(projector)
        }
      }
    }
  }
  return [...CORE_PROJECTORS, ...[...others].sort(compareGoStrings)]
}

function stepStates(ws: Workspace, workflow: ArtifactRef, index: ReferenceIndex): string[] {
  const out: string[] = []
  for (const reference of index.outgoing(workflow)) {
    if (reference.target?.kind !== 'subtask_template') continue
    const model = findArtifact(ws, reference.target)?.model
    if (model?.kind !== 'subtask_template' || typeof model.value.task_type !== 'string') continue
    out.push(...(findEntry(ws.plugins, model.value.task_type)?.descriptor.states ?? []))
  }
  return out
}

/**
 * `TASK_STATES`, then the catalogue `states` of the steps of the workflows of the task templates naming `render`
 * (incoming `/render_config_id`, then outgoing `/workflow_id`, then node references), then the states the config names.
 * Deduplicated, in first-seen order.
 */
export function stateChoices(
  ws: Workspace,
  index: ReferenceIndex,
  render: ArtifactRef,
  summary: RenderSummary,
): string[] {
  const choices: string[] = [...TASK_STATES]
  for (const incoming of index.incoming(render)) {
    if (!incoming.pointers.includes('/render_config_id')) continue
    for (const out of index.outgoing(incoming.from)) {
      if (out.pointers.includes('/workflow_id') && out.target !== null) {
        choices.push(...stepStates(ws, out.target, index))
      }
    }
  }
  if (summary.states !== null && !isRaw(summary.states)) choices.push(...summary.states.map((s) => s.name))
  return [...new Set(choices)]
}
