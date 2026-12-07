import type { JsonValue } from '@/domain/json/parse'
import type { PropertySchema } from '@/domain/plugins/descriptor'

export interface SchemaRow {
  /** The member name; `[]` for array items and `*` for members `additionalProperties` covers. */
  name: string
  depth: number
  schema: PropertySchema
  required: boolean
}

/** The schema's members, depth first in declaration order, for a fields table. The root itself is not a row. */
export function schemaRows(schema: PropertySchema, depth = 0): SchemaRow[] {
  const rows: SchemaRow[] = []
  const required = new Set(schema.required ?? [])
  const declared = new Set<string>()
  for (const { name, schema: member } of schema.properties ?? []) {
    declared.add(name)
    rows.push({ name, depth, schema: member, required: required.has(name) }, ...schemaRows(member, depth + 1))
  }
  for (const name of required) {
    if (!declared.has(name)) rows.push({ name, depth, schema: {}, required: true })
  }
  if (schema.items)
    rows.push({ name: '[]', depth, schema: schema.items, required: false }, ...schemaRows(schema.items, depth + 1))
  if (schema.additionalProperties) {
    rows.push(
      { name: '*', depth, schema: schema.additionalProperties, required: false },
      ...schemaRows(schema.additionalProperties, depth + 1),
    )
  }
  return rows
}

/** A JSON value on one line, for a table cell. */
export function showJson(value: JsonValue): string {
  return JSON.stringify(value)
}

/** The limits, enum and reference of a schema as short phrases. */
export function constraintsOf(schema: PropertySchema): string[] {
  const out: string[] = []
  if (schema.enum) out.push(`one of ${schema.enum.map(showJson).join(', ')}`)
  if (schema.minLength !== undefined) out.push(`min length ${schema.minLength}`)
  if (schema.minItems !== undefined) out.push(`min items ${schema.minItems}`)
  if (schema.xRef) {
    const { kind, bundle } = schema.xRef
    const where =
      bundle === null ? '' : 'literal' in bundle ? ` in ${bundle.literal}` : ` in the bundle named by ${bundle.field}`
    out.push(`refers to a ${kind}${where}`)
  }
  return out
}
