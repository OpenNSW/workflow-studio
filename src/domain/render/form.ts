import { isJsonObject } from '@/domain/artifacts/parse'
import { escapePointer } from '@/domain/json/pointer'
import type { JsonValue } from '@/domain/json/parse'

type JsonObject = { [k: string]: JsonValue }

/** A form template's JSON Schema and UI schema; or why it is not a form. */
export function readFormTemplate(
  value: JsonValue,
): { schema: JsonObject; uiSchema: JsonObject | null } | { problem: string } {
  if (!isJsonObject(value)) return { problem: 'the template is not an object' }
  if (!isJsonObject(value.schema)) return { problem: 'the template has no schema object' }
  const ui = value.uiSchema
  return { schema: value.schema, uiSchema: isJsonObject(ui) ? ui : null }
}

/** Every `x-*` keyword in the schema, with the property pointer it sits on; no keyword is named. */
export function customKeywords(schema: JsonValue): { pointer: string; keyword: string }[] {
  const out: { pointer: string; keyword: string }[] = []
  const walk = (value: JsonValue, pointer: string): void => {
    if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, `${pointer}/${i}`))
    } else if (isJsonObject(value)) {
      for (const [key, member] of Object.entries(value)) {
        if (key.startsWith('x-')) out.push({ pointer, keyword: key })
        walk(member, `${pointer}/${escapePointer(key)}`)
      }
    }
  }
  walk(schema, '')
  return out
}
