import { createAjv, defaultErrorTranslator, type ErrorTranslator, type JsonSchema } from '@jsonforms/core'

/**
 * The Ajv every form preview validates with: it fills in `default` values as it validates, and allows `$data`
 * references, which date-order rules use (`formatMaximum: { $data: "1/<sibling>" }`).
 */
export const formAjv = createAjv({ useDefaults: true, $data: true })

function parentObjectSchema(root: JsonSchema, instancePath: string): JsonSchema | undefined {
  const segments = instancePath.split('/').filter(Boolean)
  if (segments.length <= 1) return root
  let current: JsonSchema | undefined = root
  for (const seg of segments.slice(0, -1)) {
    if (!current || typeof current !== 'object' || !current.properties?.[seg]) return undefined
    current = current.properties[seg]
  }
  return current
}

/** The title of the sibling field a relative `$data` pointer (`1/<key>`) names, else its key. */
function siblingTitle(rootSchema: JsonSchema, instancePath: string, dataRef: unknown): string | undefined {
  if (typeof dataRef !== 'string') return undefined
  const match = /^\d+\/(.+)$/.exec(dataRef)
  if (!match) return undefined
  const key = match[1]
  const props = (parentObjectSchema(rootSchema, instancePath) ?? rootSchema).properties
  if (!props || typeof props !== 'object') return key
  const sibling = props[key] as JsonSchema | undefined
  return sibling && typeof sibling === 'object' && typeof sibling.title === 'string' ? sibling.title : key
}

/**
 * JSON Forms' error text, except that a date later than the sibling date it must not pass reads "<this> cannot be later
 * than <that>", with both fields' titles, instead of Ajv's format-comparison message.
 */
export function formErrorTranslator(rootSchema: JsonSchema): ErrorTranslator {
  return (error, translate, uischema) => {
    const parent = error.parentSchema as (JsonSchema & { formatMaximum?: { $data?: unknown } }) | undefined
    if (error.keyword === 'formatMaximum' && parent && typeof parent === 'object') {
      const self = typeof parent.title === 'string' ? parent.title : 'This date'
      const other = siblingTitle(rootSchema, error.instancePath, parent.formatMaximum?.$data)
      if (other) return `${self} cannot be later than ${other}`
    }
    return defaultErrorTranslator(error, translate, uischema)
  }
}
