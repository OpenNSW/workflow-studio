import { rulesFor } from '@/domain/artifacts/kinds'
import { isJsonObject } from '@/domain/artifacts/parse'
import type { ArtifactKind } from '@/domain/artifacts/types'
import { jsonEqual, type JsonValue } from '@/domain/json/parse'
import { escapePointer } from '@/domain/json/pointer'
import type { DescriptorWarning, JsonType, PropertySchema, RequiredWhen, XRef } from '@/domain/plugins/descriptor'
import { SINCE, honoured, notHonouredReason, type DescriptorVersion, type SinceTable } from '@/domain/plugins/since'

const JSON_TYPES: readonly JsonType[] = ['object', 'string', 'boolean', 'number', 'integer', 'array']
const FIELD_REFERENCE = /^\$\{([^}]+)\}$/

/**
 * Reads a property schema from the descriptor's JSON. `pointer` is where `raw` sits in the descriptor file and
 * `version` is the file's declared version. A keyword that is unknown, not yet honoured at that version, or given a bad
 * value is ignored with a warning; an `x-ref` or `x-requiredWhen` that has such a member is dropped whole.
 */
export function readPropertySchema(
  raw: JsonValue,
  pointer: string,
  path: string,
  version: DescriptorVersion,
  since: SinceTable = SINCE,
): { schema: PropertySchema; warnings: DescriptorWarning[] } {
  const warnings: DescriptorWarning[] = []
  const warn = (code: DescriptorWarning['code'], at: string, message: string, keyword?: string): void => {
    warnings.push({ path, code, message, pointer: at, ...(keyword === undefined ? {} : { keyword }) })
  }

  const read = (value: JsonValue, at: string): PropertySchema => {
    if (!isJsonObject(value)) {
      warn('unsupported_keyword', at, 'a schema must be an object; it is read as accepting any value', 'schema')
      return {}
    }
    const schema: PropertySchema = {}
    // `type` first, because minLength, minItems and x-ref depend on it.
    const keys = Object.keys(value).sort((a, b) => Number(b === 'type') - Number(a === 'type'))
    for (const keyword of keys) {
      const member = value[keyword]
      const here = `${at}/${escapePointer(keyword)}`
      if (!honoured(since, `keyword.${keyword}`, version)) {
        warn(
          'unsupported_keyword',
          here,
          `keyword "${keyword}" ${notHonouredReason(since, `keyword.${keyword}`)}; it is ignored`,
          keyword,
        )
        continue
      }
      const bad = (why: string): void =>
        warn('unsupported_keyword', here, `keyword "${keyword}" ${why}; it is ignored`, keyword)
      switch (keyword) {
        case 'type':
          if (typeof member === 'string' && JSON_TYPES.includes(member as JsonType)) schema.type = member as JsonType
          else bad(`needs one of ${JSON_TYPES.join(', ')}`)
          break
        case 'title':
        case 'description':
          if (typeof member === 'string') schema[keyword] = member
          else bad('needs a string')
          break
        case 'default':
          schema.default = member
          break
        case 'x-prefill':
          schema.prefill = member
          break
        case 'enum':
          if (Array.isArray(member) && member.length > 0) schema.enum = member
          else bad('needs a non-empty array')
          break
        case 'minLength':
        case 'minItems': {
          const needs = keyword === 'minLength' ? 'string' : 'array'
          if (schema.type !== needs) bad(`applies only to a "${needs}" schema`)
          else if (typeof member !== 'number' || !Number.isInteger(member) || member < 0) {
            bad('needs an integer of at least 0')
          } else schema[keyword] = member
          break
        }
        case 'properties':
          if (!isJsonObject(member)) bad('needs an object of schemas')
          else {
            schema.properties = Object.entries(member).map(([name, sub]) => ({
              name,
              schema: read(sub, `${here}/${escapePointer(name)}`),
            }))
          }
          break
        case 'required':
          if (Array.isArray(member) && member.every((n) => typeof n === 'string')) schema.required = member
          else bad('needs an array of strings')
          break
        case 'x-requiredWhen': {
          const when = readRequiredWhen(member, here)
          if (when !== null) schema.requiredWhen = when
          break
        }
        case 'items':
          if (isJsonObject(member)) schema.items = read(member, here)
          else bad('needs one schema')
          break
        case 'additionalProperties':
          if (member === true) schema.additionalProperties = {}
          else if (isJsonObject(member)) schema.additionalProperties = read(member, here)
          else bad('needs a schema or true')
          break
        case 'x-ref': {
          const ref = readXRef(member, here, schema.type)
          if (ref !== null) schema.xRef = ref
          break
        }
      }
    }
    return schema
  }

  /** Members of a keyword object that this file doesn't honour; the keyword is dropped whole when there are any. */
  const strangeMember = (member: { [k: string]: JsonValue }, scope: string, here: string): boolean => {
    let strange = false
    for (const name of Object.keys(member)) {
      if (!honoured(since, `${scope}.${name}`, version)) {
        strange = true
        warn(
          'unsupported_keyword',
          here,
          `"${scope}" member "${name}" ${notHonouredReason(since, `${scope}.${name}`)}; the whole keyword is ignored`,
          scope,
        )
      }
    }
    return strange
  }

  const readRequiredWhen = (member: JsonValue, here: string): RequiredWhen | null => {
    if (!isJsonObject(member)) {
      warn('unsupported_keyword', here, 'keyword "x-requiredWhen" needs an object; it is ignored', 'x-requiredWhen')
      return null
    }
    if (strangeMember(member, 'x-requiredWhen', here)) return null
    if (typeof member.input !== 'string' || member.input === '' || typeof member.mapped !== 'boolean') {
      warn(
        'unsupported_keyword',
        here,
        'keyword "x-requiredWhen" needs a string "input" and a boolean "mapped"; it is ignored',
        'x-requiredWhen',
      )
      return null
    }
    return { input: member.input, mapped: member.mapped }
  }

  const readXRef = (member: JsonValue, here: string, type: JsonType | undefined): XRef | null => {
    const drop = (why: string): null => {
      warn('unsupported_keyword', here, `keyword "x-ref" ${why}; it is ignored`, 'x-ref')
      return null
    }
    if (!isJsonObject(member)) return drop('needs an object')
    if (type !== 'string') return drop('applies only to a "string" schema')
    if (strangeMember(member, 'x-ref', here)) return null
    const kind = member.kind
    if (typeof kind !== 'string' || rulesFor(kind) === undefined) return drop('needs a known artifact "kind"')
    if (!honoured(since, `x-ref.kind.${kind}`, version)) {
      warn(
        'unsupported_keyword',
        here,
        `"x-ref" kind "${kind}" ${notHonouredReason(since, `x-ref.kind.${kind}`)}; the whole keyword is ignored`,
        'x-ref',
      )
      return null
    }
    let bundle: XRef['bundle'] = null
    if (member.bundle !== undefined) {
      if (typeof member.bundle !== 'string' || member.bundle === '') return drop('needs a non-empty string "bundle"')
      const field = FIELD_REFERENCE.exec(member.bundle)
      bundle = field === null ? { literal: member.bundle } : { field: field[1] }
    }
    return { kind: kind as ArtifactKind, bundle }
  }

  return { schema: read(raw, pointer), warnings }
}

export type PropertyProblemCode =
  'missing_required' | 'missing_required_when' | 'wrong_type' | 'not_in_enum' | 'too_short' | 'too_few_items'

export interface PropertyProblem {
  code: PropertyProblemCode
  pointer: string
  message: string
  expected?: JsonType | JsonValue[] | number
  condition?: RequiredWhen
  /** Set only on `missing_required_when`: false when the condition can hold but may not (a `?`/`?!`-mapped input). */
  certain?: boolean
}

/** Input presence for conditional rules: `always` (some key mapping it has no `?`/`?!` suffix), `maybe` (only `?` or `?!` keys). */
export type InputPresence = ReadonlyMap<string, 'always' | 'maybe'>

function matchesType(type: JsonType, value: JsonValue): boolean {
  switch (type) {
    case 'object':
      return isJsonObject(value)
    case 'array':
      return Array.isArray(value)
    case 'string':
      return typeof value === 'string'
    case 'boolean':
      return typeof value === 'boolean'
    case 'number':
      return typeof value === 'number'
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value)
  }
}

const AN: Record<JsonType, string> = {
  object: 'an object',
  string: 'a string',
  boolean: 'a boolean',
  number: 'a number',
  integer: 'an integer',
  array: 'an array',
}

function labelOf(pointer: string): string {
  const last = pointer.slice(pointer.lastIndexOf('/') + 1)
  return last.replace(/~1/g, '/').replace(/~0/g, '~')
}

/** Whether a `requiredWhen` condition holds for certain, can hold, or does not hold, given the node's inputs. */
function conditionHolds(when: RequiredWhen, inputs: InputPresence): 'certain' | 'maybe' | 'no' {
  const presence = inputs.get(when.input)
  if (presence === 'maybe') return 'maybe'
  const mapped = presence === 'always'
  return mapped === when.mapped ? 'certain' : 'no'
}

/**
 * Checks `value` against `schema`. Problems come in declaration order: for each object, the declared members in order,
 * then the `required` names that aren't declared, then the members `additionalProperties` covers. A value of the wrong
 * type gets that one problem and nothing more. Conditional requirements are checked only when `inputs` is given.
 */
export function checkValue(
  schema: PropertySchema,
  value: JsonValue,
  pointer: string,
  inputs?: InputPresence,
): PropertyProblem[] {
  const problems: PropertyProblem[] = []
  const label = labelOf(pointer)

  if (schema.type !== undefined && !matchesType(schema.type, value)) {
    return [
      {
        code: 'wrong_type',
        pointer,
        message: `\`${label}\` must be ${AN[schema.type]}`,
        expected: schema.type,
      },
    ]
  }
  if (schema.enum !== undefined && !schema.enum.some((e) => jsonEqual(e, value))) {
    problems.push({
      code: 'not_in_enum',
      pointer,
      message: `\`${label}\` must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}`,
      expected: schema.enum,
    })
  }
  if (schema.minLength !== undefined && typeof value === 'string' && [...value].length < schema.minLength) {
    problems.push({
      code: 'too_short',
      pointer,
      message: `\`${label}\` must be at least ${schema.minLength} character${schema.minLength === 1 ? '' : 's'} long`,
      expected: schema.minLength,
    })
  }
  if (schema.minItems !== undefined && Array.isArray(value) && value.length < schema.minItems) {
    problems.push({
      code: 'too_few_items',
      pointer,
      message: `\`${label}\` must have at least ${schema.minItems} item${schema.minItems === 1 ? '' : 's'}`,
      expected: schema.minItems,
    })
  }

  if (isJsonObject(value)) problems.push(...checkMembers(schema, value, pointer, inputs))
  if (Array.isArray(value) && schema.items) {
    const items = schema.items
    value.forEach((item, i) => problems.push(...checkValue(items, item, `${pointer}/${i}`, inputs)))
  }
  return problems
}

function checkMembers(
  schema: PropertySchema,
  value: { [k: string]: JsonValue },
  pointer: string,
  inputs: InputPresence | undefined,
): PropertyProblem[] {
  const problems: PropertyProblem[] = []
  const required = new Set(schema.required ?? [])
  const declared = new Set<string>()
  const at = (name: string): string => `${pointer}/${escapePointer(name)}`

  for (const { name, schema: member } of schema.properties ?? []) {
    declared.add(name)
    if (Object.hasOwn(value, name)) {
      problems.push(...checkValue(member, value[name], at(name), inputs))
    } else if (required.has(name)) {
      problems.push({ code: 'missing_required', pointer: at(name), message: `\`${name}\` is required` })
    } else if (member.requiredWhen !== undefined && inputs !== undefined) {
      const holds = conditionHolds(member.requiredWhen, inputs)
      if (holds !== 'no') {
        const { input, mapped } = member.requiredWhen
        problems.push({
          code: 'missing_required_when',
          pointer: at(name),
          message: `\`${name}\` is required when the \`${input}\` input is ${mapped ? 'mapped' : 'not mapped'}${holds === 'maybe' ? ' (it is mapped only optionally)' : ''}`,
          condition: member.requiredWhen,
          certain: holds === 'certain',
        })
      }
    }
  }
  for (const name of required) {
    if (!declared.has(name) && !Object.hasOwn(value, name)) {
      problems.push({ code: 'missing_required', pointer: at(name), message: `\`${name}\` is required` })
    }
  }
  const extra = schema.additionalProperties
  if (extra !== undefined) {
    for (const [name, member] of Object.entries(value)) {
      if (!declared.has(name)) problems.push(...checkValue(extra, member, at(name), inputs))
    }
  }
  return problems
}
