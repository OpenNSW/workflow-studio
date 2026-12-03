import { useFieldsLocked } from '@/ui/fieldLock'
import { Switch, Text } from '@radix-ui/themes'
import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact } from '@/domain/artifacts/types'
import { getAt, setList, setSwitch, setText } from '@/domain/json/edit'
import type { JsonValue } from '@/domain/json/parse'
import { artifactChoices } from '@/domain/templates/pickers'
import { applyUndeclared } from '@/domain/templates/step'
import type { Workspace } from '@/domain/workspace'
import { JsonField } from '@/templates/JsonField'
import { Block, Labelled } from '@/templates/Labelled'
import { PickerField, TextRow } from '@/templates/Pickers'
import { StringListField } from '@/templates/StringListField'
import type { TemplateDraft } from '@/templates/useTemplateDraft'

export interface EditorProps {
  workspace: Workspace
  artifact: Artifact
  draft: TemplateDraft
}

const MODELLED = ['id', 'type', 'workflow_id', 'render_config_id', 'claimable', 'read']

const text = (value: JsonValue | undefined): string => (typeof value === 'string' ? value : '')

/**
 * A task template: its type, the workflow and render config it names, whether it is claimable and who may read it.
 * Members this editor doesn't model are edited as JSON.
 */
export function TaskTemplateEditor({ workspace, artifact, draft }: EditorProps) {
  const locked = useFieldsLocked()
  const { draft: value, loaded, edit } = draft
  const bundle = artifact.ref.bundle
  const field = (key: string) => getAt(value, [key])
  const set = (key: string, next: string) => edit((v) => setText(v, [key], next, loaded))
  const claimable = field('claimable')
  const roles = getAt(value, ['read', 'roles'])
  const rest = isJsonObject(value)
    ? Object.fromEntries(Object.entries(value).filter(([key]) => !MODELLED.includes(key)))
    : {}
  return (
    <div className="flex flex-col gap-5">
      <Labelled title="Id" name="id" hint="The id names the artifact in the manifest; it isn't edited here.">
        <Text size="2" className="font-mono [overflow-wrap:anywhere]">
          {text(field('id'))}
        </Text>
      </Labelled>
      <TextRow name="type" pointer="/type" title="Type" value={text(field('type'))} onCommit={(t) => set('type', t)} />
      <PickerField
        name="workflow_id"
        pointer="/workflow_id"
        title="Workflow"
        value={text(field('workflow_id'))}
        options={artifactChoices(workspace, bundle, 'workflow').map((c) => c.id)}
        onCommit={(t) => set('workflow_id', t)}
      />
      <PickerField
        name="render_config_id"
        pointer="/render_config_id"
        title="Render config"
        value={text(field('render_config_id'))}
        options={artifactChoices(workspace, bundle, 'generic_template', ['render_config']).map((c) => c.id)}
        onCommit={(t) => set('render_config_id', t)}
      />
      <Labelled
        title="Claimable"
        name="claimable"
        hint={claimable === undefined ? 'Not set in the file; it stays unset until you turn it on.' : undefined}
      >
        <Switch
          aria-label="claimable"
          disabled={locked}
          checked={claimable === true}
          onCheckedChange={(on) => edit((v) => setSwitch(v, ['claimable'], on, loaded))}
        />
      </Labelled>
      <Block title="Who can read it">
        <Labelled title="Roles" name="read.roles">
          <StringListField
            label="read.roles"
            value={Array.isArray(roles) ? roles : []}
            onChange={(next) => edit((v) => setList(v, ['read', 'roles'], next, loaded))}
          />
        </Labelled>
      </Block>
      <Block title="Other members">
        <JsonField
          label="Other members"
          pointer="/other"
          value={rest}
          onChange={(next) =>
            edit((v) => (isJsonObject(v) && isJsonObject(next) ? applyUndeclared(v, MODELLED, next) : v))
          }
          onError={(e) => draft.setJsonError('/other', e)}
        />
      </Block>
    </div>
  )
}
