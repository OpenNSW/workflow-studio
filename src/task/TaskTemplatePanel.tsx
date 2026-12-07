import { Button, Code, Heading, Text } from '@radix-ui/themes'
import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact } from '@/domain/artifacts/types'
import { referenceAt, type OpenTarget } from '@/domain/drilldown'
import type { ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import { otherFields, plainValue } from '@/canvas/fieldValues'
import { FieldList, OtherFields } from '@/canvas/inspectorParts'
import { ArtifactNotices } from '@/task/ArtifactNotices'
import { ReferenceLink } from '@/task/ReferenceLink'
import { PathText } from '@/ui/PathText'

export interface TaskTemplatePanelProps {
  workspace: Workspace
  index: ReferenceIndex
  /** A task template that loaded. */
  template: Artifact
  /** Without it the panel has no edit button. */
  onEdit?: () => void
  /** Makes the ids of the workflow and render config links. */
  onOpen?: (t: OpenTarget) => void
}

const MODELLED = ['id', 'type', 'claimable', 'read', 'workflow_id', 'render_config_id']

function Value({ value }: { value: unknown }) {
  return (
    <Code variant="ghost" className="[overflow-wrap:anywhere]">
      {plainValue(value)}
    </Code>
  )
}

function Roles({ roles }: { roles: unknown }) {
  if (!Array.isArray(roles)) return <Value value={roles} />
  if (roles.length === 0) return <Text color="gray">none</Text>
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {roles.map((role: unknown, i) => (
        <li key={`${i}\0${plainValue(role)}`}>
          <Value value={role} />
        </li>
      ))}
    </ul>
  )
}

/** A task template's own fields: its type, who may read it, its workflow and render config links. */
export function TaskTemplatePanel({ workspace, index, template, onEdit, onOpen }: TaskTemplatePanelProps) {
  const value = template.model?.kind === 'task_template' ? template.model.value : null
  if (value === null) return null
  const read = isJsonObject(value.read) ? value.read : null
  const link = (pointer: string, member: unknown) => (
    <ReferenceLink
      workspace={workspace}
      reference={referenceAt(index, template.ref, pointer)}
      value={member}
      onOpen={onOpen}
      openButton={false}
    />
  )
  const readRest = read === null ? [] : otherFields(read, ['roles']).map((f) => ({ ...f, key: `read.${f.key}` }))
  const rest = [
    ...otherFields(value, MODELLED),
    ...readRest,
    ...(value.read !== undefined && read === null ? [{ key: 'read', json: plainValue(value.read) }] : []),
  ]
  return (
    <section aria-label="Task template" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <Text size="1" color="gray" weight="medium">
          Task template
        </Text>
        <Heading as="h2" size="4" className="[overflow-wrap:anywhere]">
          {template.ref.id}
        </Heading>
        <PathText path={template.path} copy />
      </div>
      <ArtifactNotices artifact={template} />
      {onEdit && (
        <div>
          <Button size="2" variant="soft" onClick={onEdit}>
            Edit task template
          </Button>
        </div>
      )}
      <FieldList
        rows={[
          { label: 'ID', hint: 'id', value: <Value value={value.id} /> },
          {
            label: 'Type',
            hint: 'type',
            value: value.type === undefined ? <Text color="gray">not set</Text> : <Value value={value.type} />,
          },
          {
            label: 'Claimable',
            hint: 'claimable',
            value:
              value.claimable === undefined ? <Text color="gray">not set</Text> : <Value value={value.claimable} />,
          },
          ...(read === null || read.roles === undefined
            ? []
            : [{ label: 'Roles', hint: 'read.roles', value: <Roles roles={read.roles} /> }]),
          { label: 'Workflow', hint: 'workflow_id', value: link('/workflow_id', value.workflow_id) },
          {
            label: 'Render config',
            hint: 'render_config_id',
            value: link('/render_config_id', value.render_config_id),
          },
        ]}
      />
      <OtherFields fields={rest} />
    </section>
  )
}
