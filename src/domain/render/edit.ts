import { isJsonObject } from '@/domain/artifacts/parse'
import { renameKey } from '@/domain/json/edit'
import { jsonEqual, setMember, type JsonValue } from '@/domain/json/parse'
import { StudioError } from '@/domain/storage'

type JsonObject = { [k: string]: JsonValue }

function member(config: JsonObject, key: string): JsonObject {
  const value = config[key]
  return isJsonObject(value) ? value : {}
}

function withMember(config: JsonObject, key: string, value: JsonValue): JsonObject {
  const out: JsonObject = {}
  for (const [k, v] of Object.entries(config)) setMember(out, k, k === key ? value : v)
  if (!Object.hasOwn(config, key)) setMember(out, key, value)
  return out
}

function requireFreeKey(map: JsonObject, key: string, noun: string): void {
  if (key === '' || Object.hasOwn(map, key)) {
    throw new StudioError('invalid_value', `${noun} key must be non-empty and unique`)
  }
}

/** Each `layouts.<name>` list with `f` applied; members that aren't lists are kept. */
function mapLayouts(config: JsonObject, f: (list: JsonValue[]) => JsonValue[]): JsonObject {
  if (!isJsonObject(config.layouts)) return config
  const layouts: JsonObject = {}
  for (const [name, list] of Object.entries(config.layouts))
    setMember(layouts, name, Array.isArray(list) ? f(list) : list)
  return withMember(config, 'layouts', layouts)
}

/** Appends a section; it is not added to `layouts`. Refuses an empty or present key. */
export function addSection(config: JsonObject, key: string, section: JsonObject): JsonObject {
  const sections = member(config, 'sections')
  requireFreeKey(sections, key, 'Section')
  return withMember(config, 'sections', withMember(sections, key, section))
}

/** Removes a section, and drops its key from every `layouts` list. */
export function removeSection(config: JsonObject, key: string): JsonObject {
  const sections: JsonObject = {}
  for (const [k, v] of Object.entries(member(config, 'sections'))) if (k !== key) setMember(sections, k, v)
  return mapLayouts(withMember(config, 'sections', sections), (list) => list.filter((k) => k !== key))
}

/** Renames a section in place, and in every `layouts` list. Refuses an empty or present new key. */
export function renameSection(config: JsonObject, from: string, to: string): JsonObject {
  const sections = member(config, 'sections')
  if (to !== from) requireFreeKey(sections, to, 'Section')
  return mapLayouts(withMember(config, 'sections', renameKey(sections, from, to)), (list) =>
    list.map((k) => (k === from ? to : k)),
  )
}

/** `states[state] = { actions: [] }`. Refuses an empty or present state. */
export function addState(config: JsonObject, state: string): JsonObject {
  const states = member(config, 'states')
  requireFreeKey(states, state, 'State')
  return withMember(config, 'states', withMember(states, state, { actions: [] }))
}

export function removeState(config: JsonObject, state: string): JsonObject {
  const states: JsonObject = {}
  for (const [k, v] of Object.entries(member(config, 'states'))) if (k !== state) setMember(states, k, v)
  return withMember(config, 'states', states)
}

/** What the editor shows of an action: its command, or the action itself when it has none. */
export function actionItem(action: JsonValue): JsonValue {
  return isJsonObject(action) && typeof action.command === 'string' ? action.command : action
}

/** `action` with its command set to `text`, keeping its other members in place. */
function retype(action: JsonValue | undefined, text: JsonValue): JsonValue {
  if (typeof text !== 'string') return text
  if (!isJsonObject(action)) return { command: text }
  const out: JsonObject = {}
  for (const [k, v] of Object.entries(action)) setMember(out, k, k === 'command' ? text : v)
  if (!Object.hasOwn(action, 'command')) setMember(out, 'command', text)
  return out
}

/**
 * Sets a state's `actions` from the list the editor shows (`actionItem` of each action) after one edit: a command
 * retyped, a command appended, or an action removed. An action whose item is unchanged stays as it was, so an action
 * the editor can't show (not an object, or with no command) is never rewritten; a retyped one keeps its other members.
 */
export function setStateActions(config: JsonObject, state: string, items: readonly JsonValue[]): JsonObject {
  const states = member(config, 'states')
  const current = member(states, state)
  const old = Array.isArray(current.actions) ? current.actions : []
  const shown = old.map(actionItem)
  let actions: JsonValue[]
  if (items.length < old.length) {
    const removed = shown.findIndex((item, i) => i >= items.length || !jsonEqual(item, items[i]))
    actions = old.filter((_, i) => i !== removed)
  } else {
    actions = items.map((item, i) =>
      i < old.length ? (jsonEqual(item, shown[i]) ? old[i] : retype(old[i], item)) : retype(undefined, item),
    )
  }
  return withMember(config, 'states', withMember(states, state, withMember(current, 'actions', actions)))
}
