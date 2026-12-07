import { useFieldsLocked } from '@/ui/fieldLock'
import type { ReactNode } from 'react'
import { Badge, Switch, Text } from '@radix-ui/themes'
import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact, StepTemplate } from '@/domain/artifacts/types'
import { getAt, setAt, setSwitch } from '@/domain/json/edit'
import type { JsonParseError, JsonValue } from '@/domain/json/parse'
import { describeStep, type FieldDescription } from '@/domain/plugins/step'
import { xRefChoices } from '@/domain/templates/pickers'
import { applyUndeclared } from '@/domain/templates/step'
import type { Workspace } from '@/domain/workspace'
import type { Refusal } from '@/ui/CommitField'
import { JsonField } from '@/templates/JsonField'
import { Labelled } from '@/templates/Labelled'
import { PickerField, TextRow } from '@/templates/Pickers'

export interface PluginPropertiesFormProps {
  workspace: Workspace
  step: Artifact
  /** The draft of the step template. */
  value: JsonValue
  /** The step template as it is on disk. */
  loaded: JsonValue
  edit: (f: (value: JsonValue) => JsonValue) => Refusal | null
  onJsonError: (pointer: string, error: JsonParseError | null) => void
  /** Draws only the declared fields this accepts, and neither the members the descriptor doesn't declare nor an opaque step's JSON. */
  only?: (field: FieldDescription) => boolean
}

const PROPERTIES = 'plugin_properties'

function requirement(field: FieldDescription): string | null {
  if (field.requiredWhen !== null) {
    return `required when ${field.requiredWhen.input} ${field.requiredWhen.mapped ? 'is mapped' : 'is not mapped'}`
  }
  return field.required ? 'required' : null
}

const shown = (value: JsonValue | undefined): string =>
  value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value)

/** One declared field, drawn as its schema says: a choice, a switch, a picker, a number or text, or JSON. */
function PluginField({
  field,
  props,
}: {
  field: FieldDescription
  props: PluginPropertiesFormProps & { siblings: JsonValue }
}) {
  const locked = useFieldsLocked()
  const { workspace, step, loaded, edit, onJsonError, siblings } = props
  const path = [PROPERTIES, field.name]
  const { schema } = field
  const put = (next: JsonValue | undefined) => edit((v) => setAt(v, path, next, loaded))
  const mark = requirement(field)
  const marked = field.required || field.requiredWhen !== null
  const hint = !field.present && schema.default !== undefined ? `default: ${shown(schema.default)}` : schema.description
  const title = schema.title ?? field.name
  const row = (control: ReactNode) => (
    <div className="flex flex-col gap-1">
      {control}
      {mark !== null && (
        <span>
          <Badge variant="soft" color="indigo" size="1">
            {mark}
          </Badge>
        </span>
      )}
    </div>
  )

  if (schema.enum !== undefined) {
    const options = schema.enum
    const at = options.findIndex((o) => field.present && JSON.stringify(o) === JSON.stringify(field.value))
    return row(
      <Labelled title={title} name={field.name} hint={hint}>
        <select
          aria-label={field.name}
          disabled={locked}
          data-pointer={field.pointer}
          aria-required={marked ? true : undefined}
          value={at < 0 ? '' : String(at)}
          onChange={(e) => put(e.target.value === '' ? undefined : options[Number(e.target.value)])}
          className="h-8 rounded-(--radius-2) border border-(--gray-7) bg-(--color-surface) px-2 text-(length:--font-size-2)"
        >
          <option value="">{field.present && at < 0 ? shown(field.value) : ''}</option>
          {options.map((option, i) => (
            <option key={i} value={String(i)}>
              {shown(option)}
            </option>
          ))}
        </select>
      </Labelled>,
    )
  }
  if (schema.type === 'boolean') {
    return row(
      <Labelled title={title} name={field.name} hint={hint}>
        <Switch
          aria-label={field.name}
          disabled={locked}
          checked={field.value === true}
          onCheckedChange={(on) => edit((v) => setSwitch(v, path, on, loaded))}
        />
      </Labelled>,
    )
  }
  if (schema.type === 'string' && schema.xRef !== undefined) {
    const options = xRefChoices(workspace, step.ref.bundle, schema.xRef, siblings).map((c) => c.id)
    return row(
      <PickerField
        name={field.name}
        pointer={field.pointer}
        title={title}
        hint={hint}
        required={marked}
        value={typeof field.value === 'string' ? field.value : shown(field.value)}
        options={options}
        onCommit={(t) => put(t === '' ? undefined : t)}
      />,
    )
  }
  if (schema.type === 'string' || schema.type === 'number' || schema.type === 'integer') {
    const numeric = schema.type !== 'string'
    return row(
      <TextRow
        name={field.name}
        pointer={field.pointer}
        title={title}
        hint={hint}
        required={marked}
        value={shown(field.value)}
        onCommit={(t) => {
          if (t === '') return put(undefined)
          const parsed = Number(t)
          if (numeric && (Number.isNaN(parsed) || (schema.type === 'integer' && !Number.isInteger(parsed)))) {
            return { message: `${field.name} must be ${schema.type === 'integer' ? 'a whole number' : 'a number'}` }
          }
          return put(numeric ? parsed : t)
        }}
      />,
    )
  }
  return row(
    <Labelled title={title} name={field.name} hint={hint}>
      <JsonField
        label={field.name}
        pointer={field.pointer}
        value={field.present ? field.value : undefined}
        onChange={(next) => put(next)}
        onError={(e) => onJsonError(field.pointer, e)}
      />
    </Labelled>,
  )
}

/**
 * The `plugin_properties` of a step template, drawn from its plugin's descriptor: required marks, choices, switches and
 * pickers of the kind an `x-ref` names. Members the descriptor doesn't declare are edited as JSON, and a step whose
 * plugin has no descriptor gets one JSON field for the whole value.
 */
export function PluginPropertiesForm(props: PluginPropertiesFormProps) {
  const { workspace, value, loaded, edit, onJsonError, only } = props
  // The model types a step's members loosely; the draft is the parsed file, so it has the same shape.
  const step = isJsonObject(value) ? (value as unknown as StepTemplate) : ({ id: '' } as StepTemplate)
  const description = describeStep(step, workspace.plugins)
  const properties = getAt(value, [PROPERTIES])
  if (description.opaque && only !== undefined) return null
  if (description.opaque) {
    return (
      <div className="flex flex-col gap-2">
        <Text size="2" color="amber">
          {description.taskType === null
            ? 'opaque plugin: task_type is not a string, so no descriptor describes plugin_properties.'
            : `opaque plugin: no descriptor for ${description.taskType}, so plugin_properties is edited as JSON.`}
        </Text>
        <JsonField
          label={PROPERTIES}
          pointer={`/${PROPERTIES}`}
          value={properties}
          onChange={(next) => edit((v) => setAt(v, [PROPERTIES], next, loaded))}
          onError={(e) => onJsonError(`/${PROPERTIES}`, e)}
        />
      </div>
    )
  }
  const declared = description.fields.map((f) => f.name)
  const rest = Object.fromEntries(
    description.undeclared.flatMap((m) => (m.name === null ? [] : [[m.name, m.value] as const])),
  )
  const whole = description.undeclared.find((m) => m.name === null)
  return (
    <div role="group" aria-label={PROPERTIES} className="flex flex-col gap-4">
      {description.fields.filter(only ?? (() => true)).map((field) => (
        <PluginField key={field.name} field={field} props={{ ...props, siblings: properties ?? {} }} />
      ))}
      {only === undefined && whole !== undefined && (
        <Labelled title="plugin_properties isn't an object" name={PROPERTIES}>
          <JsonField
            label="Whole plugin_properties"
            pointer={`/${PROPERTIES}`}
            value={whole.value}
            onChange={(next) => edit((v) => setAt(v, [PROPERTIES], next, loaded))}
            onError={(e) => onJsonError(`/${PROPERTIES}`, e)}
          />
        </Labelled>
      )}
      {only === undefined && whole === undefined && (
        <Labelled title="Members the plugin doesn't describe" name={PROPERTIES}>
          <JsonField
            label="Other plugin_properties members"
            pointer={`/${PROPERTIES}/other`}
            value={rest}
            onChange={(next) =>
              edit((v) => {
                const current = getAt(v, [PROPERTIES])
                if (!isJsonObject(current) || !isJsonObject(next)) return v
                return setAt(v, [PROPERTIES], applyUndeclared(current, declared, next), loaded)
              })
            }
            onError={(e) => onJsonError(`/${PROPERTIES}/other`, e)}
          />
        </Labelled>
      )}
    </div>
  )
}
