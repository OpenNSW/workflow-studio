import type { ReactNode } from 'react'
import { Badge, Button, Code, Text } from '@radix-ui/themes'
import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact } from '@/domain/artifacts/types'
import { assignFieldReferences, type OpenTarget } from '@/domain/drilldown'
import { describeStep, type FieldDescription, type StepDescription } from '@/domain/plugins/step'
import type { Reference, ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import { otherFields, plainValue } from '@/canvas/fieldValues'
import {
  Chips,
  EnumBadge,
  FieldList,
  Mono,
  OtherFields,
  PanelObject,
  Section,
  type FieldRow,
} from '@/canvas/inspectorParts'
import { ArtifactNotices } from '@/task/ArtifactNotices'
import { LoadErrorNote } from '@/task/LoadErrorNote'
import { ReferenceLink } from '@/task/ReferenceLink'
import { ObjectHeader } from '@/ui/ObjectHeader'
import { useShowAllFields } from '@/ui/showAllFields'

export interface StepInspectorProps {
  workspace: Workspace
  index: ReferenceIndex
  step: Artifact
  onOpen?: (t: OpenTarget) => void
  /** Without it the inspector has no edit button. */
  onEdit?: () => void
}

const MODELLED = ['id', 'task_type', 'output_namespace', 'plugin_properties', 'draft', 'extensions']

function Json({ value }: { value: unknown }) {
  return <Mono>{plainValue(value)}</Mono>
}

/** When the field must be set, or null for an optional one. */
function requirement(field: FieldDescription): string | null {
  if (field.requiredWhen !== null) {
    return `required when ${field.requiredWhen.input} ${field.requiredWhen.mapped ? 'is mapped' : 'is not mapped'}`
  }
  return field.required ? 'required' : null
}

/** The pointer's depth below `/plugin_properties`: 0 for a top-level member. */
const depthOf = (pointer: string): number => Math.max(0, pointer.split('/').length - 3)

function FieldItem({
  field,
  references,
  workspace,
  index,
  onOpen,
}: {
  field: FieldDescription
  references: Reference[]
  workspace: Workspace
  index: ReferenceIndex
  onOpen?: (t: OpenTarget) => void
}) {
  const showAll = useShowAllFields()
  const only = references.length === 1 ? references[0] : undefined
  // A link to the very id the field holds already shows that id.
  const valueIsLink = only !== undefined && only.targetId === field.value
  const required = requirement(field)
  const unset = !field.present && required === null
  return (
    <li
      className="flex flex-col gap-1 py-2"
      style={{ paddingLeft: `${depthOf(field.pointer) * 12}px` }}
      {...(unset ? { 'data-unset': '', hidden: !showAll } : {})}
    >
      <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Code variant="ghost" size="2" weight="medium" className="[overflow-wrap:break-word]">
          {field.name}
        </Code>
        {!valueIsLink &&
          (field.present ? (
            <Json value={field.value} />
          ) : (
            <Text size="2" color="gray">
              absent
              {field.schema.default !== undefined && <> · default: {plainValue(field.schema.default)}</>}
            </Text>
          ))}
      </span>
      {references.map((reference) => (
        <ReferenceLink
          key={reference.pointers.join('\0')}
          workspace={workspace}
          index={index}
          reference={reference}
          value={field.value}
          onOpen={onOpen}
        />
      ))}
      {(required !== null || field.schema.description !== undefined) && (
        <span className="flex flex-wrap items-baseline gap-2">
          {required !== null && (
            <Badge variant="soft" color="indigo" size="1">
              {required}
            </Badge>
          )}
          {field.schema.description !== undefined && (
            <Text size="1" color="gray">
              {field.schema.description}
            </Text>
          )}
        </span>
      )}
    </li>
  )
}

function Extension({ item }: { item: unknown }) {
  if (!isJsonObject(item) || typeof item.id !== 'string') return <Json value={item} />
  const { id, phase, properties, ...rest } = item
  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap items-baseline gap-x-3">
        <Code variant="ghost" size="2" weight="medium">
          {id}
        </Code>
        {phase !== undefined && (
          <Text size="2">
            phase <Json value={phase} />
          </Text>
        )}
      </span>
      {properties !== undefined && <Json value={properties} />}
      {Object.keys(rest).length > 0 && <Json value={rest} />}
    </span>
  )
}

function Extensions({ value }: { value: unknown }) {
  if (!Array.isArray(value)) return <Json value={value} />
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {value.map((item: unknown, i) => (
        <li key={i} className="flex flex-col gap-1">
          <Extension item={item} />
        </li>
      ))}
    </ul>
  )
}

function Plugin({ description, namespace }: { description: StepDescription; namespace: ReactNode }) {
  const { entry, taskType } = description
  const rows: FieldRow[] = [
    {
      label: 'Plugin',
      hint: 'task_type',
      value:
        taskType === null ? (
          <Text color="gray">not a string</Text>
        ) : (
          <span className="inline-flex flex-wrap items-center gap-2">
            <EnumBadge value={taskType} />
            {entry !== null && <Text size="2">{entry.descriptor.title}</Text>}
          </span>
        ),
    },
  ]
  if (entry !== null) {
    if (entry.descriptor.mode !== null)
      rows.push({ label: 'Mode', value: <Text size="2">{entry.descriptor.mode}</Text> })
    if (entry.descriptor.states.length > 0) {
      rows.push({ label: 'States', value: <Chips values={entry.descriptor.states} label="States" /> })
    }
  }
  if (namespace !== null) rows.push({ label: 'Writes to', hint: 'output_namespace', value: namespace })
  return (
    <>
      <FieldList rows={rows} />
      {description.opaque && (
        <Text size="2" color="amber">
          {taskType === null
            ? 'opaque plugin: task_type is not a string'
            : `opaque plugin: the target host must register ${taskType}`}
        </Text>
      )}
    </>
  )
}

/** A step template as its plugin's descriptor reads it: the plugin, each declared field with its links, and the rest. */
export function StepInspector({ workspace, index, step, onOpen, onEdit }: StepInspectorProps) {
  if (step.model?.kind !== 'subtask_template') {
    return (
      <PanelObject label="Step template">
        <Text size="1" color="gray" weight="medium" className="tracking-wide uppercase">
          Step template
        </Text>
        {step.loadError === null ? (
          <Text size="2" color="amber">{`${step.ref.id} is not a step template`}</Text>
        ) : (
          <LoadErrorNote artifact={step} />
        )}
      </PanelObject>
    )
  }
  const value = step.model.value
  const description = describeStep(value, workspace.plugins)
  const { byField, other } = assignFieldReferences(
    index.outgoing(step.ref),
    description.fields.map((f) => f.pointer),
  )
  const namespace = value.output_namespace === undefined ? null : <Json value={value.output_namespace} />
  const rest = otherFields(value, MODELLED)
  return (
    <PanelObject label="Step template">
      <ObjectHeader kind="Step template" title={step.ref.id} id={step.ref.id} path={step.path} level="3" />
      <ArtifactNotices artifact={step} />
      {onEdit && (
        <div>
          <Button size="2" variant="soft" onClick={onEdit}>
            Edit step template
          </Button>
        </div>
      )}
      <Plugin description={description} namespace={namespace} />
      {description.fields.length > 0 && (
        <Section title="Fields">
          <ul className="m-0 flex list-none flex-col divide-y divide-(--gray-a4) p-0">
            {description.fields.map((field) => (
              <FieldItem
                key={field.pointer}
                field={field}
                references={byField.get(field.pointer) ?? []}
                workspace={workspace}
                index={index}
                onOpen={onOpen}
              />
            ))}
          </ul>
        </Section>
      )}
      {description.undeclared.length > 0 && (
        <Section title="Not described by the plugin">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {description.undeclared.map((member) => (
              <li key={member.pointer} className="flex flex-col gap-1">
                <Code variant="ghost" size="2" weight="medium">
                  {member.name ?? 'plugin_properties'}
                </Code>
                <Json value={member.value} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      {other.length > 0 && (
        <Section title="Other links">
          <div className="flex flex-col gap-2">
            {other.map((reference) => (
              <ReferenceLink
                key={reference.pointers.join('\0')}
                workspace={workspace}
                index={index}
                reference={reference}
                value={undefined}
                onOpen={onOpen}
              />
            ))}
          </div>
        </Section>
      )}
      {value.draft !== undefined && (
        <Section title="Draft">
          <Json value={value.draft} />
        </Section>
      )}
      {value.extensions !== undefined && (
        <Section title="Extensions">
          <Extensions value={value.extensions} />
        </Section>
      )}
      <OtherFields fields={rest} />
    </PanelObject>
  )
}
