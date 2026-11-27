import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact, ArtifactKind, StepTemplate, WorkflowNode } from '@/domain/artifacts/types'
import type { JsonValue } from '@/domain/json/parse'
import { escapePointer } from '@/domain/json/pointer'
import { findEntry, type CatalogueEntry, type PluginCatalogue } from '@/domain/plugins/catalogue'
import type { PropertySchema, RequiredWhen } from '@/domain/plugins/descriptor'
import { checkValue, type InputPresence, type PropertyProblem } from '@/domain/plugins/schema'
import type { RawReference } from '@/domain/references'

const PROPERTIES = '/plugin_properties'

export interface FieldDescription {
  name: string
  pointer: string
  schema: PropertySchema
  required: boolean
  requiredWhen: RequiredWhen | null
  present: boolean
  value: JsonValue | undefined
  declaredBy: 'properties' | 'additionalProperties'
}

export interface UndeclaredMember {
  /** Null only for a whole opaque or non-object value. */
  name: string | null
  pointer: string
  value: JsonValue
}

export interface StepDescription {
  /** The step's task_type if it is a string; equals entry.descriptor.taskType when entry is set. */
  taskType: string | null
  entry: CatalogueEntry | null
  opaque: boolean
  fields: FieldDescription[]
  undeclared: UndeclaredMember[]
}

function entryOf(step: StepTemplate, catalogue: PluginCatalogue): CatalogueEntry | null {
  return typeof step.task_type === 'string' ? (findEntry(catalogue, step.task_type) ?? null) : null
}

/** The value `plugin_properties` is checked as: an absent or null value reads as `{}`, as Go reads a null config. */
function propertiesOf(step: StepTemplate): JsonValue {
  const value = step.plugin_properties
  return value === undefined || value === null ? {} : value
}

/**
 * What a step's `plugin_properties` holds, set against its plugin's descriptor: one field per declared member (present
 * or not), and the members the descriptor doesn't declare, kept as they are. A step with no descriptor is opaque.
 */
export function describeStep(step: StepTemplate, catalogue: PluginCatalogue): StepDescription {
  const entry = entryOf(step, catalogue)
  const taskType = typeof step.task_type === 'string' ? step.task_type : null
  const raw = step.plugin_properties
  if (entry === null) {
    return {
      taskType,
      entry: null,
      opaque: true,
      fields: [],
      undeclared: raw === undefined ? [] : [{ name: null, pointer: PROPERTIES, value: raw }],
    }
  }

  const schema = entry.descriptor.properties
  const value = propertiesOf(step)
  const members = isJsonObject(value) ? value : {}
  const required = new Set(schema.required ?? [])
  const fields: FieldDescription[] = []
  const field = (name: string, member: PropertySchema, declaredBy: FieldDescription['declaredBy']): void => {
    const present = Object.hasOwn(members, name)
    fields.push({
      name,
      pointer: `${PROPERTIES}/${escapePointer(name)}`,
      schema: member,
      required: required.has(name),
      requiredWhen: member.requiredWhen ?? null,
      present,
      value: present ? members[name] : undefined,
      declaredBy,
    })
  }

  const declared = new Set<string>()
  for (const { name, schema: member } of schema.properties ?? []) {
    declared.add(name)
    field(name, member, 'properties')
  }
  for (const name of required) {
    if (!declared.has(name)) {
      declared.add(name)
      field(name, {}, 'properties')
    }
  }
  const undeclared: UndeclaredMember[] = []
  if (!isJsonObject(value)) {
    undeclared.push({ name: null, pointer: PROPERTIES, value })
  } else {
    for (const [name, member] of Object.entries(value)) {
      if (declared.has(name)) continue
      if (schema.additionalProperties !== undefined) field(name, schema.additionalProperties, 'additionalProperties')
      else undeclared.push({ name, pointer: `${PROPERTIES}/${escapePointer(name)}`, value: member })
    }
  }
  return { taskType, entry, opaque: false, fields, undeclared }
}

/**
 * The problems in a step's `plugin_properties` against its descriptor, none for a step without one. `inputs` are the
 * inputs of the workflow node that starts the step; without them, conditional requirements aren't checked.
 */
export function checkPluginProperties(
  step: StepTemplate,
  catalogue: PluginCatalogue,
  inputs?: InputPresence,
): PropertyProblem[] {
  const entry = entryOf(step, catalogue)
  if (entry === null) return []
  return checkValue(entry.descriptor.properties, propertiesOf(step), PROPERTIES, inputs)
}

/**
 * The inputs a workflow node gives its step, from the node's `input_mapping`: the first dot segment of each mapped
 * value. An input is `always` when some key mapping it has no `?` or `?!` suffix, else `maybe`.
 */
export function inputsOfNode(node: WorkflowNode): InputPresence {
  const mapping = node.input_mapping
  const out = new Map<string, 'always' | 'maybe'>()
  if (!isJsonObject(mapping)) return out
  for (const [key, target] of Object.entries(mapping)) {
    if (typeof target !== 'string') continue
    const name = target.split('.')[0]
    if (name === '') continue
    if (!(key.endsWith('?') || key.endsWith('?!'))) out.set(name, 'always')
    else if (!out.has(name)) out.set(name, 'maybe')
  }
  return out
}

interface Link {
  /** Undefined is the step's own bundle; null is unknown. */
  bundle: string | null | undefined
  kind: ArtifactKind
  id: string
  pointers: string[]
}

type JsonObject = { [k: string]: JsonValue }

/** Walks the value alongside its schema; `enclosing` is the nearest object value, where a `${field}` bundle is read. */
function collectLinks(
  schema: PropertySchema,
  value: JsonValue,
  pointer: string,
  enclosing: JsonObject | null,
  links: Link[],
): void {
  if (typeof value === 'string' && schema.xRef !== undefined) {
    const { kind, bundle } = schema.xRef
    let target: string | null | undefined
    if (bundle !== null && 'literal' in bundle) target = bundle.literal
    else if (bundle !== null) {
      const sibling = enclosing?.[bundle.field]
      target = typeof sibling === 'string' && sibling !== '' ? sibling : null
    }
    links.push({ bundle: target, kind, id: value, pointers: [pointer] })
  } else if (Array.isArray(value) && schema.items !== undefined) {
    const items = schema.items
    value.forEach((item, i) => collectLinks(items, item, `${pointer}/${i}`, enclosing, links))
  } else if (isJsonObject(value)) {
    const declared = new Set<string>()
    for (const { name, schema: member } of schema.properties ?? []) {
      declared.add(name)
      if (Object.hasOwn(value, name))
        collectLinks(member, value[name], `${pointer}/${escapePointer(name)}`, value, links)
    }
    if (schema.additionalProperties !== undefined) {
      for (const [name, member] of Object.entries(value)) {
        if (!declared.has(name)) {
          collectLinks(schema.additionalProperties, member, `${pointer}/${escapePointer(name)}`, value, links)
        }
      }
    }
  }
}

const bundleKey = (bundle: string | null | undefined): string =>
  bundle === undefined ? 'own' : bundle === null ? 'unknown' : `named:${bundle}`

/**
 * A reference source for buildReferenceIndex: the `x-ref` links of each loaded step template, one per distinct
 * (bundle, kind, id) with every pointer that holds it. A `${field}` bundle is the sibling's value, or unknown (always
 * dangling) when that sibling isn't a non-empty string; no bundle means the step's own.
 */
export function pluginReferenceSource(catalogue: PluginCatalogue): (artifact: Artifact) => RawReference[] {
  return (artifact) => {
    if (artifact.model?.kind !== 'subtask_template') return []
    const step = artifact.model.value
    const entry = entryOf(step, catalogue)
    if (entry === null || step.plugin_properties === undefined) return []
    const links: Link[] = []
    collectLinks(entry.descriptor.properties, step.plugin_properties, PROPERTIES, null, links)

    const merged = new Map<string, Link>()
    for (const link of links) {
      const key = JSON.stringify([bundleKey(link.bundle), link.kind, link.id])
      const seen = merged.get(key)
      if (seen) seen.pointers.push(...link.pointers)
      else merged.set(key, link)
    }
    return [...merged.values()].map((link) => ({
      pointer: link.pointers[0],
      targetId: link.id,
      targetKinds: [link.kind],
      targetBundle: link.bundle,
      pointers: link.pointers,
    }))
  }
}
