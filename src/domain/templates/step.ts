import { setMember, type JsonValue } from '@/domain/json/parse'
import type { CatalogueEntry } from '@/domain/plugins/catalogue'

type JsonObject = { [k: string]: JsonValue }

export const EXTENSION_PHASES = ['PRE_RESUME', 'POST_RESUME'] as const

/** Every top-level property's `prefill` (`x-prefill`), in `properties` order, required or not. Never `default`. */
export function prefillProperties(entry: CatalogueEntry): JsonObject {
  const out: JsonObject = {}
  for (const { name, schema } of entry.descriptor.properties.properties ?? []) {
    if (schema.prefill !== undefined) setMember(out, name, schema.prefill)
  }
  return out
}

/**
 * `props` with the members the descriptor doesn't declare replaced by `next`'s: removed ones are deleted, changed ones
 * are set in place and new ones are appended. Declared members are untouched.
 */
export function applyUndeclared(props: JsonObject, declared: readonly string[], next: JsonObject): JsonObject {
  const out: JsonObject = {}
  for (const [key, value] of Object.entries(props)) {
    if (declared.includes(key)) setMember(out, key, value)
    else if (Object.hasOwn(next, key)) setMember(out, key, next[key])
  }
  for (const [key, value] of Object.entries(next)) {
    if (!declared.includes(key) && !Object.hasOwn(props, key)) setMember(out, key, value)
  }
  return out
}
