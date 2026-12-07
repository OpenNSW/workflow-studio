import { setMember, type JsonValue } from '@/domain/json/parse'
import { StudioError } from '@/domain/storage'

export type JsonPath = readonly (string | number)[]

type JsonObject = { [k: string]: JsonValue }

function isObject(v: JsonValue | undefined): v is JsonObject {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

/** The value at `path`, or undefined when a step of the path is missing or crosses a scalar. */
export function getAt(value: JsonValue, path: JsonPath): JsonValue | undefined {
  let here: JsonValue | undefined = value
  for (const key of path) {
    if (typeof key === 'number') {
      if (!Array.isArray(here)) return undefined
      here = here[key]
    } else {
      if (!isObject(here) || !Object.hasOwn(here, key)) return undefined
      here = here[key]
    }
  }
  return here
}

function pointerText(path: JsonPath): string {
  return path.length === 0 ? 'the root' : `/${path.join('/')}`
}

function objectWith(entries: readonly (readonly [string, JsonValue])[]): JsonObject {
  const out: JsonObject = {}
  for (const [k, v] of entries) setMember(out, k, v)
  return out
}

/**
 * Where a key that `loaded` has goes in `keys`: after its nearest loaded predecessor that is still present, else first.
 * A key `loaded` doesn't have is appended.
 */
function insertionIndex(keys: readonly string[], key: string, loadedKeys: readonly string[] | null): number {
  const at = loadedKeys?.indexOf(key) ?? -1
  if (loadedKeys === null || at < 0) return keys.length
  for (let i = at - 1; i >= 0; i--) {
    const found = keys.indexOf(loadedKeys[i])
    if (found >= 0) return found + 1
  }
  return 0
}

function setIn(
  value: JsonValue | undefined,
  path: JsonPath,
  depth: number,
  next: JsonValue | undefined,
  loaded: JsonValue,
): JsonValue | undefined {
  if (depth === path.length) return next
  const key = path[depth]
  const here = path.slice(0, depth)
  // A container that `loaded` doesn't have is dropped when its last member goes.
  const dropWhenEmpty = depth > 0 && getAt(loaded, here) === undefined

  if (typeof key === 'number') {
    if (!Array.isArray(value)) {
      if (value === undefined)
        throw new StudioError('invalid_value', `${pointerText(here)} has no list to put item ${key} in`)
      throw new StudioError('invalid_value', `${pointerText(here)} isn't a list`)
    }
    if (!Number.isInteger(key) || key < 0 || key > value.length) {
      throw new StudioError('invalid_value', `${pointerText(path)} is outside the list`)
    }
    const child = setIn(value[key], path, depth + 1, next, loaded)
    const items = [...value]
    if (child === undefined) {
      items.splice(key, 1)
      return items.length === 0 && dropWhenEmpty ? undefined : items
    }
    items[key] = child
    return items
  }

  if (value !== undefined && !isObject(value)) {
    throw new StudioError('invalid_value', `${pointerText(here)} isn't an object, so ${pointerText(path)} can't be set`)
  }
  const entries = Object.entries(value ?? {})
  const at = entries.findIndex(([k]) => k === key)
  const child = setIn(at < 0 ? undefined : entries[at][1], path, depth + 1, next, loaded)
  if (child === undefined) {
    if (at < 0) return value
    entries.splice(at, 1)
    return entries.length === 0 && dropWhenEmpty ? undefined : objectWith(entries)
  }
  if (at >= 0) {
    entries[at] = [key, child]
    return objectWith(entries)
  }
  const loadedHere = getAt(loaded, here)
  const loadedKeys = isObject(loadedHere) ? Object.keys(loadedHere) : null
  const insertAt = insertionIndex(
    entries.map(([k]) => k),
    key,
    loadedKeys,
  )
  entries.splice(insertAt, 0, [key, child])
  return objectWith(entries)
}

/**
 * A copy with `next` at `path` (`undefined` deletes); only the path is copied.
 * - An existing key keeps its position.
 * - A key that `loaded` has at this path is put back at its loaded position: after its nearest loaded predecessor still
 *   present, else first.
 * - Any other new key is appended.
 * - Missing object containers are created.
 * - After a delete, a container left empty is removed when `loaded` has nothing at its path.
 * So changing a value and changing it back gives a value `jsonEqual` to `loaded`, with the same key order.
 * Throws StudioError('invalid_value') when the path crosses a scalar.
 */
export function setAt(value: JsonValue, path: JsonPath, next: JsonValue | undefined, loaded: JsonValue): JsonValue {
  if (path.length === 0) {
    if (next === undefined) throw new StudioError('invalid_value', 'the root value can not be deleted')
    return next
  }
  return setIn(value, path, 0, next, loaded) ?? {}
}

/** Renames in place; refuses a missing `from`, an empty `to` or one already present (`invalid_value`). */
export function renameKey(obj: JsonObject, from: string, to: string): JsonObject {
  if (to === '') throw new StudioError('invalid_value', 'A key must not be empty')
  if (!Object.hasOwn(obj, from)) throw new StudioError('invalid_value', `There is no key "${from}"`)
  if (from === to) return obj
  if (Object.hasOwn(obj, to)) throw new StudioError('invalid_value', `The key "${to}" is already there`)
  return objectWith(Object.entries(obj).map(([k, v]) => [k === from ? to : k, v] as const))
}

/** on → true. off → false when `loaded` has the member, else the member is removed (absent stays absent until set). */
export function setSwitch(value: JsonValue, path: JsonPath, on: boolean, loaded: JsonValue): JsonValue {
  if (on) return setAt(value, path, true, loaded)
  return setAt(value, path, getAt(loaded, path) === undefined ? undefined : false, loaded)
}

/**
 * `text` at `path`. Empty text removes the member, unless `loaded` holds an empty string there, which an edit that
 * ends empty again puts back.
 */
export function setText(value: JsonValue, path: JsonPath, text: string, loaded: JsonValue): JsonValue {
  const remove = text === '' && getAt(loaded, path) !== ''
  return setAt(value, path, remove ? undefined : text, loaded)
}

/** `list` at `path`. An empty list removes the member, unless `loaded` holds an empty list there. */
export function setList(value: JsonValue, path: JsonPath, list: JsonValue[], loaded: JsonValue): JsonValue {
  const was = getAt(loaded, path)
  const remove = list.length === 0 && !(Array.isArray(was) && was.length === 0)
  return setAt(value, path, remove ? undefined : list, loaded)
}
