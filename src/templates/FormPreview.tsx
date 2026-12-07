import { useEffect, useMemo, useRef, useState } from 'react'
import type { JsonSchema, UISchemaElement } from '@jsonforms/core'
import { JsonForms } from '@jsonforms/react'
import {
  FormStepsProvider,
  isStepperUiSchema,
  radixRenderers,
  SearchServiceProvider,
  UploadProvider,
} from '@opennsw/jsonforms-renderers'
import { Callout } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { JsonValue } from '@/domain/json/parse'
import { isPresentEmpty, missingFieldsKey, requiredErrors, type RequiredFieldError } from '@/domain/render/formErrors'
import type { StaticDataLookup } from '@/domain/render/staticData'
import { formAjv, formErrorTranslator } from '@/templates/formAjv'
import { previewDownload, previewSearchServices, previewUpload } from '@/templates/formServices'
import '@/templates/portalForm.css'

type JsonObject = { [k: string]: JsonValue }

export interface FormPreviewProps {
  schema: JsonObject
  uiSchema: JsonObject | null
  /** Draws every control disabled and the values as answers, as a form section with no legal button. */
  readonly: boolean
  /** The data the form starts with; another object starts it again from that data. */
  seed?: JsonObject
  /** Shows what is wrong with the data, as the trader sees it after pressing a button that needs a complete form. */
  showErrors?: boolean
  /** Called when a stepper's Continue is pressed on a step with errors, which shows them. */
  onShowErrors?: () => void
  /** The workspace's static data, which `x-search` fields over `static-data` offer. */
  staticData?: StaticDataLookup
  /** Draws the form on a card as wide as the trader portal's task page. */
  framed?: boolean
}

const NO_DATA: JsonObject = {}
const NO_ERRORS: RequiredFieldError[] = []

/** What the trader portal says over a form whose required fields aren't all filled in. */
export const REQUIRED_FIELDS_NOTE = 'Please fill in all required fields.'

/**
 * A copy of `seed` with the schema's defaults filled in, as the form shows them before anything is typed. A schema Ajv
 * can't compile has no defaults to give.
 */
function withDefaults(schema: JsonObject, seed: JsonObject | undefined): Record<string, unknown> {
  const copy = structuredClone(seed ?? NO_DATA) as Record<string, unknown>
  try {
    formAjv.validate(schema as JsonSchema, copy)
  } catch {
    // compileProblem reports it.
  }
  return copy
}

/** Why Ajv can't compile the schema, or null when it can. */
function compileProblem(schema: JsonObject): string | null {
  try {
    formAjv.compile(schema as JsonSchema)
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

/**
 * A form drawn as the trader portal draws it: JSON Forms with the OpenNSW radix renderers, Ajv filling in defaults, and
 * a stepper's steps when the UI schema asks for one. The data stays in this component: nothing typed is saved or sent.
 * Search fields over static data read the workspace's rows; a file is taken by name only. A schema Ajv can't compile
 * throws, for the boundary around the preview to show.
 */
export default function FormPreview({
  schema,
  uiSchema,
  readonly,
  seed,
  showErrors = false,
  onShowErrors,
  staticData,
  framed = false,
}: FormPreviewProps) {
  const problem = useMemo(() => compileProblem(schema), [schema])
  const [data, setData] = useState(() => withDefaults(schema, seed))
  // JSON Forms reports changes through a debounce, which can fire after the preview is gone.
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // What JSON Forms is handed as `data`. JSON Forms resets its own data to this prop whenever the schema, UI schema,
  // validation mode or extra errors change, so it catches up with what was typed at exactly those moments and no others:
  // handing it every change back would overwrite input it hasn't reported yet.
  const [fed, setFed] = useState(data)
  const [seenSeed, setSeenSeed] = useState(seed)
  const reseeded = seenSeed !== seed
  if (reseeded) {
    const next = withDefaults(schema, seed)
    setSeenSeed(seed)
    setData(next)
    setFed(next)
  }

  const missing = useMemo(() => requiredErrors(schema, data), [schema, data])
  // Ajv reports a missing key itself; only a key that is there but empty needs an error of its own.
  const candidate = showErrors ? missing.filter((e) => isPresentEmpty(data, e)) : NO_ERRORS
  const [stable, setStable] = useState(NO_ERRORS)
  const additionalErrors = missingFieldsKey(candidate) === missingFieldsKey(stable) ? stable : candidate
  if (additionalErrors !== stable) setStable(additionalErrors)
  const validationMode = showErrors ? 'ValidateAndShow' : 'ValidateAndHide'

  const [lastFed, setLastFed] = useState({ additionalErrors, validationMode, schema, uiSchema })
  if (reseeded) {
    // The new seed is what JSON Forms is handed, whatever else changes with it.
    setLastFed({ additionalErrors, validationMode, schema, uiSchema })
  } else if (
    lastFed.additionalErrors !== additionalErrors ||
    lastFed.validationMode !== validationMode ||
    lastFed.schema !== schema ||
    lastFed.uiSchema !== uiSchema
  ) {
    if (fed !== data) setFed(data)
    setLastFed({ additionalErrors, validationMode, schema, uiSchema })
  }

  const stepper = isStepperUiSchema(uiSchema)
  const [onLastStep, setOnLastStep] = useState(!stepper)
  const i18n = useMemo(() => ({ locale: 'en', translateError: formErrorTranslator(schema as JsonSchema) }), [schema])
  const services = useMemo(() => previewSearchServices(staticData), [staticData])
  if (problem !== null) throw new Error(`the schema doesn’t compile: ${problem}`)

  const form = (
    <div className={stepper ? '' : framed ? 'p-4 sm:p-6' : ''} data-form-review={readonly ? '' : undefined}>
      <FormStepsProvider onStepChange={({ last }) => setOnLastStep(last)} onInvalidStep={onShowErrors}>
        <JsonForms
          schema={schema}
          uischema={(uiSchema ?? undefined) as UISchemaElement | undefined}
          data={fed}
          ajv={formAjv}
          renderers={radixRenderers}
          readonly={readonly}
          additionalErrors={additionalErrors}
          validationMode={validationMode}
          i18n={i18n}
          onChange={({ data: next }) => {
            if (mounted.current) setData((next ?? {}) as Record<string, unknown>)
          }}
        />
      </FormStepsProvider>
    </div>
  )
  return (
    <SearchServiceProvider services={services}>
      <UploadProvider onUpload={previewUpload} getDownloadUrl={previewDownload}>
        <div className="portal-form flex min-w-0 flex-col gap-3" data-stepper={stepper ? '' : undefined}>
          {!readonly && showErrors && missing.length > 0 && onLastStep && (
            <Callout.Root color="red" size="1" role="status">
              <Callout.Icon>
                <ExclamationTriangleIcon />
              </Callout.Icon>
              <Callout.Text>{REQUIRED_FIELDS_NOTE}</Callout.Text>
            </Callout.Root>
          )}
          {framed && !stepper ? <div className="portal-form-card">{form}</div> : form}
        </div>
      </UploadProvider>
    </SearchServiceProvider>
  )
}
