import { Button, Text } from '@radix-ui/themes'
import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact } from '@/domain/artifacts/types'
import { artifactTitle } from '@/domain/displayNames'
import { referenceAt, type OpenTarget } from '@/domain/drilldown'
import type { ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import { otherFields, plainValue } from '@/canvas/fieldValues'
import { Chips, EnumBadge, FieldList, NotSet, OtherFields, PanelObject, RawValue } from '@/canvas/inspectorParts'
import { ArtifactNotices } from '@/task/ArtifactNotices'
import { ReferenceLink } from '@/task/ReferenceLink'
import { ObjectHeader } from '@/ui/ObjectHeader'

export interface TaskTemplatePanelProps {
  workspace: Workspace
  index: ReferenceIndex
  /** A task template that loaded. */
  template: Artifact
  /** Without it the panel has no edit button. */
  onEdit?: () => void
  /** Makes the workflow and render config links open what they name. */
  onOpen?: (t: OpenTarget) => void
}

const MODELLED = ['id', 'type', 'claimable', 'read', 'workflow_id', 'render_config_id']

function Claimable({ value }: { value: unknown }) {
  if (typeof value !== 'boolean') return <RawValue value={value} />
  return <Text size="2">{value ? 'Yes' : 'No'}</Text>
}

/**
 * A task template's own fields: its type, who may read it, its workflow and render config links. Its heading is the
 * title of its render config when that has one.
 */
export function TaskTemplatePanel({ workspace, index, template, onEdit, onOpen }: TaskTemplatePanelProps) {
  const value = template.model?.kind === 'task_template' ? template.model.value : null
  if (value === null) return null
  const read = isJsonObject(value.read) ? value.read : null
  const link = (pointer: string, member: unknown, byId = false) => (
    <ReferenceLink
      byId={byId}
      workspace={workspace}
      index={index}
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
  const title = artifactTitle(workspace, index, template) || template.ref.id
  return (
    <PanelObject label="Task template">
      <ObjectHeader kind="Task template" title={title} id={template.ref.id} path={template.path} />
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
          // The file's own id, when it isn't the id the workspace knows it by.
          ...(value.id === template.ref.id
            ? []
            : [{ label: 'File id', hint: 'id', value: <RawValue value={value.id} /> }]),
          {
            label: 'Type',
            hint: 'type',
            value: value.type === undefined ? <NotSet /> : <EnumBadge value={value.type} />,
            unset: value.type === undefined,
          },
          {
            label: 'Claimable',
            hint: 'claimable',
            value: value.claimable === undefined ? <NotSet /> : <Claimable value={value.claimable} />,
            unset: value.claimable === undefined,
          },
          {
            label: 'Roles',
            hint: 'read.roles',
            value: read === null || read.roles === undefined ? <NotSet /> : <Chips values={read.roles} label="Roles" />,
            unset: read === null || read.roles === undefined,
          },
          { label: 'Workflow', hint: 'workflow_id', value: link('/workflow_id', value.workflow_id) },
          {
            label: 'Render config',
            hint: 'render_config_id',
            // The render config's title is this panel's heading already.
            value: link('/render_config_id', value.render_config_id, true),
          },
        ]}
      />
      <OtherFields fields={rest} />
    </PanelObject>
  )
}
