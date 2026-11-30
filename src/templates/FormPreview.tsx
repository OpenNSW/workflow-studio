import { useState } from 'react'
import type { UISchemaElement } from '@jsonforms/core'
import { JsonForms } from '@jsonforms/react'
import { vanillaCells, vanillaRenderers } from '@jsonforms/vanilla-renderers'
import type { JsonValue } from '@/domain/json/parse'

export interface FormPreviewProps {
  schema: { [k: string]: JsonValue }
  uiSchema: { [k: string]: JsonValue } | null
  /** Draws every control disabled, as a state with no legal button does. */
  readonly: boolean
}

/**
 * A form template drawn by JSON Forms with the vanilla renderers. The data is local and goes nowhere, and nothing is
 * validated, so the preview shows the form's fields, labels, required marks and read-only state.
 */
export default function FormPreview({ schema, uiSchema, readonly }: FormPreviewProps) {
  const [data, setData] = useState<unknown>({})
  return (
    <div className="form-preview">
      <JsonForms
        schema={schema}
        uischema={(uiSchema ?? undefined) as UISchemaElement | undefined}
        data={data}
        renderers={vanillaRenderers}
        cells={vanillaCells}
        readonly={readonly}
        validationMode="NoValidation"
        onChange={({ data: next }) => setData(next)}
      />
    </div>
  )
}
