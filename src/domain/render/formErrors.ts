import { isJsonObject } from '@/domain/artifacts/parse'
import type { JsonValue } from '@/domain/json/parse'

/**
 * An Ajv-shaped `required` error. JSON Forms places it on the missing control, and the radix renderers turn its message,
 * which must stay exactly this, into "<label> is required".
 */
export interface RequiredFieldError {
  instancePath: string
  schemaPath: string
  keyword: 'required'
  params: { missingProperty: string }
  message: 'is a required property'
}

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === 'string' && value.trim() === '') return true
  return Array.isArray(value) && value.length === 0
}

/**
 * A `required` error for every required field that is missing or empty (blank text, an empty list), down through the
 * objects and list items the data holds. JSON Schema's `required` only checks that a key is there, so a field cleared to
 * `""` would otherwise pass.
 */
export function requiredErrors(schema: JsonValue | undefined, data: unknown, instancePath = ''): RequiredFieldError[] {
  if (!isJsonObject(schema)) return []
  const out: RequiredFieldError[] = []
  const obj =
    data !== null && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null
  if (Array.isArray(schema.required)) {
    for (const key of schema.required) {
      if (typeof key === 'string' && isEmpty(obj?.[key])) {
        out.push({
          instancePath,
          schemaPath: '#/required',
          keyword: 'required',
          params: { missingProperty: key },
          message: 'is a required property',
        })
      }
    }
  }
  if (isJsonObject(schema.properties) && obj !== null) {
    for (const [key, member] of Object.entries(schema.properties)) {
      if (obj[key] === undefined) continue
      out.push(...requiredErrors(member, obj[key], `${instancePath}/${key}`))
    }
  }
  if (isJsonObject(schema.items) && Array.isArray(data)) {
    const items = schema.items
    data.forEach((item, i) => out.push(...requiredErrors(items, item, `${instancePath}/${i}`)))
  }
  return out
}

function valueAt(data: unknown, instancePath: string): unknown {
  return instancePath
    .split('/')
    .filter(Boolean)
    .reduce<unknown>((current, part) => {
      if (current === null || typeof current !== 'object') return undefined
      return Array.isArray(current) ? current[Number(part)] : (current as Record<string, unknown>)[part]
    }, data)
}

/** Whether the field the error names is in the data but empty, which Ajv's own `required` check lets through. */
export function isPresentEmpty(data: unknown, error: RequiredFieldError): boolean {
  const parent = valueAt(data, error.instancePath)
  if (parent === null || typeof parent !== 'object' || Array.isArray(parent)) return false
  return Object.prototype.hasOwnProperty.call(parent, error.params.missingProperty)
}

/** A key for a list of required errors: two lists with the same key name the same missing fields. */
export function missingFieldsKey(errors: readonly RequiredFieldError[]): string {
  return errors.map((e) => `${e.instancePath}:${e.params.missingProperty}`).join(',')
}
