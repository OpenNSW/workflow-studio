import type { ArtifactKind } from '@/domain/artifacts/types'
import { isJsonObject } from '@/domain/artifacts/parse'
import { parseJson, type JsonValue } from '@/domain/json/parse'
import { escapePointer } from '@/domain/json/pointer'
import { readPropertySchema } from '@/domain/plugins/schema'
import {
  DESCRIPTOR_VERSION,
  SINCE,
  honoured,
  notHonouredReason,
  type DescriptorVersion,
  type SinceTable,
} from '@/domain/plugins/since'
import type { StoreErrorCode } from '@/shared/wire'

export type JsonType = 'object' | 'string' | 'boolean' | 'number' | 'integer' | 'array'
export interface XRef {
  kind: ArtifactKind
  bundle: { literal: string } | { field: string } | null
}
export interface RequiredWhen {
  input: string
  mapped: boolean
}
export interface PropertySchema {
  type?: JsonType
  title?: string
  description?: string
  default?: JsonValue
  prefill?: JsonValue
  enum?: JsonValue[]
  minLength?: number
  minItems?: number
  properties?: { name: string; schema: PropertySchema }[]
  required?: string[]
  requiredWhen?: RequiredWhen
  items?: PropertySchema
  additionalProperties?: PropertySchema
  xRef?: XRef
}

export interface PluginDescriptor {
  version: DescriptorVersion
  taskType: string
  title: string
  description: string
  source: string
  mode: 'sync' | 'suspends' | null
  states: string[]
  outputNamespace: 'required' | 'optional' | 'unused' | null
  propertiesInvalid: 'parks' | 'ignored'
  properties: PropertySchema
  inputs: { name: string; description: string; required: boolean }[]
  outputs: { name: string; description: string }[]
}

export interface DescriptorWarning {
  /** The file the warning concerns. */
  path: string
  code: 'newer_minor' | 'unknown_member' | 'unknown_value' | 'unsupported_keyword'
  message: string
  /** Pointer into the descriptor file. */
  pointer: string
  keyword?: string
}

export interface DescriptorProblem {
  /** `plugins/A.json`, `builtin/X.json`, or `plugins` for a listing failure. */
  path: string
  code:
    | 'invalid_json'
    | 'duplicate_key'
    | 'unknown_schema_version'
    | 'task_type_mismatch'
    | 'invalid_descriptor'
    | 'descriptor_dir_is_bundle'
    | StoreErrorCode
  message: string
  line?: number
  column?: number
}

/** The majors the studio reads: the current one and every older major it shipped with. */
const READABLE_MAJORS: readonly number[] = [DESCRIPTOR_VERSION.major]

const SCHEMA_PATTERN = /^workflow-studio\/plugin@(\d+)(?:\.(\d+))?$/

class Reader {
  readonly warnings: DescriptorWarning[] = []
  readonly path: string
  readonly version: DescriptorVersion
  readonly since: SinceTable

  constructor(path: string, version: DescriptorVersion, since: SinceTable) {
    this.path = path
    this.version = version
    this.since = since
  }

  warn(code: DescriptorWarning['code'], pointer: string, message: string, keyword?: string): void {
    this.warnings.push({ path: this.path, code, message, pointer, ...(keyword === undefined ? {} : { keyword }) })
  }

  /** True when `key` is honoured; otherwise warns `code` at `pointer` and returns false. */
  accept(key: string, code: 'unknown_member' | 'unknown_value', pointer: string, what: string): boolean {
    if (honoured(this.since, key, this.version)) return true
    this.warn(code, pointer, `${what} ${notHonouredReason(this.since, key)}; it is ignored`)
    return false
  }
}

function invalid(path: string, message: string): { problem: DescriptorProblem } {
  return { problem: { path, code: 'invalid_descriptor', message } }
}

function stringMember(obj: Record<string, JsonValue>, name: string, nonEmpty: boolean): string | null {
  const v = obj[name]
  return typeof v === 'string' && (!nonEmpty || v !== '') ? v : null
}

type Enumerated<T extends string> = { value: T | null } | { wrong: true }

/** Reads an enum member: a wrong type is refused, an unknown or not-yet-honoured value warns and reads as null. */
function readEnum<T extends string>(
  reader: Reader,
  raw: JsonValue | undefined,
  scope: string,
  values: readonly T[],
  pointer: string,
): Enumerated<T> {
  if (typeof raw !== 'string') return { wrong: true }
  const known = values.find((v) => v === raw)
  if (known !== undefined && honoured(reader.since, `${scope}.${known}`, reader.version)) return { value: known }
  const reason = known === undefined ? 'is not a known value' : notHonouredReason(reader.since, `${scope}.${known}`)
  reader.warn('unknown_value', pointer, `${scope} "${raw}" ${reason}; it is read as unknown`)
  return { value: null }
}

/**
 * Reads a descriptor file. `expectedTaskType` is the file's base name, or null to skip the name check. Within a major
 * version the reading is lenient: an unknown or not-yet-honoured member, value or keyword is a warning with a
 * fallback. `since` is the table of the format's items; the default is the studio's own.
 */
export function parseDescriptor(
  path: string,
  text: string,
  expectedTaskType: string | null,
  since: SinceTable = SINCE,
): { descriptor: PluginDescriptor; warnings: DescriptorWarning[] } | { problem: DescriptorProblem } {
  const parsed = parseJson(text)
  if (!parsed.ok) {
    const { code, message, line, column } = parsed.error
    return { problem: { path, code, message, line, column } }
  }
  const root = parsed.value
  const declared = isJsonObject(root) ? root.schema : undefined
  const match = typeof declared === 'string' ? SCHEMA_PATTERN.exec(declared) : null
  const version: DescriptorVersion | null =
    match === null ? null : { major: Number(match[1]), minor: match[2] === undefined ? 0 : Number(match[2]) }
  if (!isJsonObject(root) || version === null || !READABLE_MAJORS.includes(version.major)) {
    const shown = typeof declared === 'string' ? `"${declared}"` : 'missing or not a string'
    const newer = version !== null && version.major > DESCRIPTOR_VERSION.major
    const why = newer
      ? `is for a newer format than this studio reads (major ${DESCRIPTOR_VERSION.major} and older)`
      : `is not a format this studio reads; expected "workflow-studio/plugin@${DESCRIPTOR_VERSION.major}[.<minor>]"`
    return { problem: { path, code: 'unknown_schema_version', message: `"schema" is ${shown}, which ${why}` } }
  }

  const reader = new Reader(path, version, since)
  if (version.minor > DESCRIPTOR_VERSION.minor) {
    reader.warn(
      'newer_minor',
      '/schema',
      `written for format ${version.major}.${version.minor}; items newer than ${DESCRIPTOR_VERSION.major}.${DESCRIPTOR_VERSION.minor} are not checked`,
    )
  }

  // A member that isn't honoured is treated as absent.
  const members: Record<string, JsonValue> = {}
  for (const [name, value] of Object.entries(root)) {
    if (reader.accept(`descriptor.${name}`, 'unknown_member', `/${escapePointer(name)}`, `member "${name}"`)) {
      members[name] = value
    }
  }

  const taskType = stringMember(members, 'taskType', true)
  if (taskType === null) return invalid(path, '"taskType" must be a non-empty string')
  if (expectedTaskType !== null && taskType !== expectedTaskType) {
    return {
      problem: {
        path,
        code: 'task_type_mismatch',
        message: `"taskType" is "${taskType}" but the file is named for "${expectedTaskType}"`,
      },
    }
  }
  const title = stringMember(members, 'title', true)
  if (title === null) return invalid(path, '"title" must be a non-empty string')
  const source = stringMember(members, 'source', true)
  if (source === null) return invalid(path, '"source" must be a non-empty string')
  const description = members.description === undefined ? '' : stringMember(members, 'description', false)
  if (description === null) return invalid(path, '"description" must be a string')

  const mode = readEnum(reader, members.mode, 'mode', ['sync', 'suspends'] as const, '/mode')
  if ('wrong' in mode) return invalid(path, '"mode" must be "sync" or "suspends"')

  const rawStates = members.states ?? []
  if (!Array.isArray(rawStates) || rawStates.some((s) => typeof s !== 'string')) {
    return invalid(path, '"states" must be an array of strings')
  }
  const states = rawStates as string[]

  const outputNamespace = readEnum(
    reader,
    members.outputNamespace,
    'outputNamespace',
    ['required', 'optional', 'unused'] as const,
    '/outputNamespace',
  )
  if ('wrong' in outputNamespace) {
    return invalid(path, '"outputNamespace" must be "required", "optional" or "unused"')
  }

  let propertiesInvalid: 'parks' | 'ignored' = 'parks'
  if (members.propertiesInvalid !== undefined) {
    const read = readEnum(
      reader,
      members.propertiesInvalid,
      'propertiesInvalid',
      ['parks', 'ignored'] as const,
      '/propertiesInvalid',
    )
    if ('wrong' in read) return invalid(path, '"propertiesInvalid" must be "parks" or "ignored"')
    propertiesInvalid = read.value ?? 'parks'
  }

  const rawProperties = members.properties
  if (!isJsonObject(rawProperties) || (rawProperties.type !== undefined && rawProperties.type !== 'object')) {
    return invalid(path, '"properties" must be a JSON schema object of type "object"')
  }
  const props = readPropertySchema(rawProperties, '/properties', path, version, since)
  reader.warnings.push(...props.warnings)

  const inputs = readNamed(reader, members.inputs, 'inputs', 'input', true)
  if ('problem' in inputs) return invalid(path, inputs.problem)
  const outputs = readNamed(reader, members.outputs, 'outputs', 'output', false)
  if ('problem' in outputs) return invalid(path, outputs.problem)

  return {
    descriptor: {
      version,
      taskType,
      title,
      description,
      source,
      mode: mode.value,
      states,
      outputNamespace: outputNamespace.value,
      propertiesInvalid,
      properties: { ...props.schema, type: 'object' },
      inputs: inputs.items.map((i) => ({ name: i.name, description: i.description, required: i.required === true })),
      outputs: outputs.items.map((o) => ({ name: o.name, description: o.description })),
    },
    warnings: reader.warnings,
  }
}

interface NamedItem {
  name: string
  description: string
  required?: boolean
}

/** Reads `inputs` or `outputs`: an array of `{name, description?, required?}`; unknown members warn. */
function readNamed(
  reader: Reader,
  raw: JsonValue | undefined,
  member: 'inputs' | 'outputs',
  scope: 'input' | 'output',
  withRequired: boolean,
): { items: NamedItem[] } | { problem: string } {
  if (raw === undefined) return { items: [] }
  if (!Array.isArray(raw)) return { problem: `"${member}" must be an array` }
  const items: NamedItem[] = []
  for (const [i, entry] of raw.entries()) {
    if (!isJsonObject(entry) || typeof entry.name !== 'string') {
      return { problem: `"${member}[${i}]" must be an object with a string "name"` }
    }
    if (entry.description !== undefined && typeof entry.description !== 'string') {
      return { problem: `"${member}[${i}].description" must be a string` }
    }
    if (withRequired && entry.required !== undefined && typeof entry.required !== 'boolean') {
      return { problem: `"${member}[${i}].required" must be a boolean` }
    }
    const honouredKeys = new Set<string>()
    for (const key of Object.keys(entry)) {
      const known = withRequired || key !== 'required'
      if (
        known &&
        reader.accept(
          `${scope}.${key}`,
          'unknown_member',
          `/${member}/${i}/${escapePointer(key)}`,
          `${scope} member "${key}"`,
        )
      ) {
        honouredKeys.add(key)
      } else if (!known) {
        reader.warn(
          'unknown_member',
          `/${member}/${i}/${key}`,
          `${scope} member "${key}" is not part of the format; it is ignored`,
        )
      }
    }
    if (!honouredKeys.has('name')) return { problem: `"${member}[${i}].name" is not honoured by this format version` }
    items.push({
      name: entry.name,
      description: honouredKeys.has('description') ? (entry.description ?? '') : '',
      ...(withRequired ? { required: honouredKeys.has('required') && entry.required === true } : {}),
    })
  }
  return { items }
}

export { DESCRIPTOR_VERSION, SINCE, type DescriptorVersion, type SinceTable }
