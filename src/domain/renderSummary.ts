import { isJsonObject } from '@/domain/artifacts/parse'
import type { JsonValue } from '@/domain/json/parse'
import { escapePointer } from '@/domain/json/pointer'

/** A value that isn't the shape the summary expects, kept as written. */
export type Raw = { raw: JsonValue }
export type Member = [string, JsonValue]

export interface HandleSummary {
  command?: JsonValue
  label?: JsonValue
  element?: JsonValue
  other: Member[]
}

export interface VisibleWhenSummary {
  states?: JsonValue
  requireDataKey?: JsonValue
  requireClaim?: JsonValue
  other: Member[]
}

export interface SectionSummary {
  key: string
  /** `/sections/<escaped key>` */
  pointer: string
  templateId?: JsonValue
  projector?: JsonValue
  dataKey?: JsonValue
  title?: JsonValue
  visibleWhen: VisibleWhenSummary | Raw | null
  handles: (HandleSummary | Raw)[] | Raw | null
  other: Member[]
  /** The section as written, when it isn't an object. */
  value?: JsonValue
}

export interface ActionSummary {
  command?: JsonValue
  other: Member[]
}

export interface StateSummary {
  name: string
  actions: (ActionSummary | Raw)[] | Raw | null
  order?: JsonValue
  other: Member[]
  /** The state as written, when it isn't an object. */
  value?: JsonValue
}

export interface RenderSummary {
  title?: JsonValue
  type?: JsonValue
  files?: JsonValue
  sections: SectionSummary[] | Raw | null
  states: StateSummary[] | Raw | null
  /** `id`, `layouts` and any member the summary doesn't model. */
  other: Member[]
}

/** The members of `value` named in `known`, as an object of those that are present, and the rest in file order. */
function split<K extends string>(
  value: { [k: string]: JsonValue },
  known: readonly K[],
): { picked: Partial<Record<K, JsonValue>>; other: Member[] } {
  const picked: Partial<Record<K, JsonValue>> = {}
  const other: Member[] = []
  for (const [key, member] of Object.entries(value)) {
    const name = known.find((k) => k === key)
    if (name === undefined) other.push([key, member])
    else picked[name] = member
  }
  return { picked, other }
}

function summarizeList<T>(value: JsonValue | undefined, item: (v: JsonValue) => T | Raw): (T | Raw)[] | Raw | null {
  if (value === undefined) return null
  return Array.isArray(value) ? value.map(item) : { raw: value }
}

function handle(value: JsonValue): HandleSummary | Raw {
  if (!isJsonObject(value)) return { raw: value }
  const { picked, other } = split(value, ['command', 'label', 'element'])
  return { ...picked, other }
}

function action(value: JsonValue): ActionSummary | Raw {
  if (!isJsonObject(value)) return { raw: value }
  const { picked, other } = split(value, ['command'])
  return { ...picked, other }
}

function visibleWhen(value: JsonValue | undefined): VisibleWhenSummary | Raw | null {
  if (value === undefined) return null
  if (!isJsonObject(value)) return { raw: value }
  const { picked, other } = split(value, ['states', 'requireDataKey', 'requireClaim'])
  return { ...picked, other }
}

function section(key: string, value: JsonValue): SectionSummary {
  const pointer = `/sections/${escapePointer(key)}`
  if (!isJsonObject(value)) return { key, pointer, visibleWhen: null, handles: null, other: [], value }
  const { picked, other } = split(value, ['templateId', 'projector', 'dataKey', 'title', 'visibleWhen', 'handles'])
  const { visibleWhen: when, handles, ...shown } = picked
  return {
    key,
    pointer,
    ...shown,
    visibleWhen: visibleWhen(when),
    handles: summarizeList(handles, handle),
    other,
  }
}

function state(name: string, value: JsonValue): StateSummary {
  if (!isJsonObject(value)) return { name, actions: null, other: [], value }
  const { picked, other } = split(value, ['actions', 'order'])
  const { actions, ...shown } = picked
  return { name, ...shown, actions: summarizeList(actions, action), other }
}

function summarizeMap<T>(value: JsonValue | undefined, entry: (key: string, v: JsonValue) => T): T[] | Raw | null {
  if (value === undefined) return null
  if (!isJsonObject(value)) return { raw: value }
  return Object.entries(value).map(([key, member]) => entry(key, member))
}

/**
 * A render config's members as the renderer reads them, in file order. Values are kept as written; a member that isn't
 * the expected shape is kept whole as `Raw`.
 */
export function summarizeRenderConfig(value: JsonValue): RenderSummary | Raw {
  if (!isJsonObject(value)) return { raw: value }
  const { picked, other } = split(value, ['title', 'type', 'files', 'sections', 'states'])
  const { sections, states, ...shown } = picked
  return {
    ...shown,
    sections: summarizeMap(sections, section),
    states: summarizeMap(states, state),
    other,
  }
}
