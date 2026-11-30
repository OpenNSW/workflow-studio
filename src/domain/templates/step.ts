import { unescapePointer } from '@/domain/json/pointer'
import { setMember, type JsonValue } from '@/domain/json/parse'
import type { StepTemplate, WorkflowNode } from '@/domain/artifacts/types'
import type { CatalogueEntry } from '@/domain/plugins/catalogue'
import { checkPluginProperties, inputsOfNode } from '@/domain/plugins/step'
import type { PropertyProblem } from '@/domain/plugins/schema'
import { parksCertainly } from '@/domain/validation/rules'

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

/**
 * The problems of `properties` that TNSW would act on for a step of `entry`'s plugin started by `node`: none when the
 * plugin ignores invalid properties, else every one but a requirement that the node's optional inputs may or may not cause.
 */
export function blockingProperties(
  entry: CatalogueEntry,
  properties: JsonValue,
  node: WorkflowNode,
): PropertyProblem[] {
  const parks = entry.descriptor.propertiesInvalid === 'parks'
  if (!parks) return []
  const step = { id: '', task_type: entry.descriptor.taskType, plugin_properties: properties } as StepTemplate
  const catalogue = { entries: [entry], problems: [] }
  return checkPluginProperties(step, catalogue, inputsOfNode(node)).filter((p) => parksCertainly(parks, p.certain))
}

/**
 * The top-level properties a new step must be given: those its plugin requires, or the node's inputs make required, that
 * its `x-prefill` doesn't fill.
 */
export function askedProperties(entry: CatalogueEntry, node: WorkflowNode): string[] {
  // A pointer segment escapes `~` and `/` in a name.
  const names = blockingProperties(entry, prefillProperties(entry), node).map((p) =>
    unescapePointer(p.pointer.split('/')[2] ?? ''),
  )
  return [...new Set(names)]
}
