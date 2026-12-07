import { isJsonObject } from '@/domain/artifacts/parse'
import type { JsonValue } from '@/domain/json/parse'

type JsonObject = { [k: string]: JsonValue }

export interface SampleOptions {
  /** The value an `x-search` field gets, such as the first row of its static data; undefined leaves it empty. */
  searchValue?: (xSearch: JsonObject) => string | undefined
  /** Today as `YYYY-MM-DD`, for `date` and `date-time` fields. */
  today?: string
}

/** Members a control computes from the rest of the form, so a sample would be overwritten or wrong. */
const DERIVED = ['x-computed', 'x-evaluate', 'x-template', 'x-text']

const MAX_DEPTH = 12

/** The local calendar day as `YYYY-MM-DD`. */
export function localDate(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** The schema a local `$ref` (`#/...`) points at in `root`, or null. */
function resolveRef(root: JsonValue, ref: string): JsonObject | null {
  if (!ref.startsWith('#')) return null
  let at: JsonValue | undefined = root
  for (const part of ref.slice(1).split('/').filter(Boolean)) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~')
    at = isJsonObject(at) ? at[key] : Array.isArray(at) ? at[Number(key)] : undefined
  }
  return at !== undefined && isJsonObject(at) ? at : null
}

function firstType(schema: JsonObject): string | null {
  const { type } = schema
  if (typeof type === 'string') return type
  if (Array.isArray(type)) {
    const found = type.find((t) => typeof t === 'string' && t !== 'null')
    return typeof found === 'string' ? found : null
  }
  if (isJsonObject(schema.properties)) return 'object'
  if (schema.items !== undefined) return 'array'
  return null
}

function sampleString(schema: JsonObject, name: string, options: Required<SampleOptions>): string | undefined {
  switch (schema.format) {
    case 'date':
      return options.today
    case 'date-time':
      return `${options.today}T09:00:00Z`
    case 'time':
      return '09:00'
    case 'email':
      return 'trader@example.com'
    case 'uri':
    case 'url':
      return 'https://example.com'
    // A file field holds a key the portal's storage hands out; there is none to make up here.
    case 'file':
    case 'data-url':
      return undefined
  }
  // A made-up value would not match the pattern, so the field is left for the person to fill.
  if (typeof schema.pattern === 'string') return undefined
  const title = typeof schema.title === 'string' && schema.title !== '' ? schema.title : name
  let text = `Sample ${title}`
  if (typeof schema.maxLength === 'number') text = text.slice(0, Math.max(0, schema.maxLength))
  if (typeof schema.minLength === 'number' && text.length < schema.minLength) {
    text = text.padEnd(schema.minLength, 'x')
  }
  return text
}

function sampleNumber(schema: JsonObject, integer: boolean): number {
  let value = 1
  if (typeof schema.minimum === 'number') value = schema.minimum
  else if (typeof schema.exclusiveMinimum === 'number') value = schema.exclusiveMinimum + 1
  if (typeof schema.maximum === 'number' && value > schema.maximum) value = schema.maximum
  return integer ? Math.ceil(value) : value
}

/**
 * A `{value, label}` pair, which a select over a `oneOf` of `value` stores, gets the title of the chosen `value` as its
 * label, so the pair reads as the select would store it.
 */
function withChoiceLabel(properties: JsonObject, out: JsonObject): JsonObject {
  const value = properties.value
  if (!isJsonObject(value) || !isJsonObject(properties.label) || !Array.isArray(value.oneOf)) return out
  const chosen = value.oneOf.find((b) => isJsonObject(b) && b.const === out.value)
  return isJsonObject(chosen) && typeof chosen.title === 'string' ? { ...out, label: chosen.title } : out
}

function sample(
  schema: JsonValue,
  name: string,
  root: JsonValue,
  options: Required<SampleOptions>,
  depth: number,
): JsonValue | undefined {
  if (!isJsonObject(schema) || depth > MAX_DEPTH) return undefined
  if (typeof schema.$ref === 'string') {
    const target = resolveRef(root, schema.$ref)
    return target === null ? undefined : sample(target, name, root, options, depth + 1)
  }
  if (DERIVED.some((k) => k in schema)) return undefined
  if (schema.default !== undefined) return schema.default
  if (schema.const !== undefined) return schema.const
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0]
  if (Array.isArray(schema.examples) && schema.examples.length > 0) return schema.examples[0]
  // Not JSON Schema, but the artifacts' forms give their sample values this way.
  if (schema.example !== undefined) return schema.example
  if (isJsonObject(schema['x-search'])) return options.searchValue(schema['x-search'])
  for (const key of ['oneOf', 'anyOf'] as const) {
    const branches = schema[key]
    if (Array.isArray(branches) && branches.length > 0) {
      const first = branches[0]
      if (isJsonObject(first) && first.const !== undefined) return first.const
      return sample(first, name, root, options, depth + 1)
    }
  }
  switch (firstType(schema)) {
    case 'object': {
      const out: JsonObject = {}
      const properties = isJsonObject(schema.properties) ? schema.properties : {}
      for (const [key, member] of Object.entries(properties)) {
        const value = sample(member, key, root, options, depth + 1)
        if (value !== undefined) out[key] = value
      }
      return withChoiceLabel(properties, out)
    }
    case 'array': {
      const { items } = schema
      const item = isJsonObject(items) ? sample(items, name, root, options, depth + 1) : undefined
      return item === undefined ? [] : [item]
    }
    case 'string':
      return sampleString(schema, name, options)
    case 'number':
      return sampleNumber(schema, false)
    case 'integer':
      return sampleNumber(schema, true)
    case 'boolean':
      return true
    default:
      return undefined
  }
}

/**
 * Plausible data for a form, for its preview: each field's `default`, `const`, first `enum` value or first example
 * (`examples`, or the `example` the artifacts' forms use) when it has one, else a value of its type that its own limits accept. Fields a control computes, file fields and strings with a
 * `pattern` stay empty. A schema that isn't an object gives an empty object.
 */
export function sampleData(schema: JsonValue, options: SampleOptions = {}): JsonObject {
  const full: Required<SampleOptions> = {
    searchValue: options.searchValue ?? (() => undefined),
    today: options.today ?? localDate(),
  }
  const out = sample(schema, '', schema, full, 0)
  return out !== undefined && isJsonObject(out) ? out : {}
}
