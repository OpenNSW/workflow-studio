import { isJsonObject } from '@/domain/artifacts/parse'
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

/** Whether a UI schema asks for a stepper: a root `Categorization` with `options.variant` `"stepper"`. */
export function isStepperForm(uiSchema: JsonValue | null | undefined): boolean {
  return (
    isJsonObject(uiSchema) &&
    uiSchema.type === 'Categorization' &&
    isJsonObject(uiSchema.options) &&
    uiSchema.options.variant === 'stepper'
  )
}
