import { useFieldsLocked } from '@/ui/fieldLock'
import { useEffect, useRef, useState } from 'react'
import { Button, IconButton, Text } from '@radix-ui/themes'
import { ArrowDownIcon, ArrowUpIcon, Cross2Icon, PlusIcon } from '@radix-ui/react-icons'
import { isJsonObject } from '@/domain/artifacts/parse'
import { getAt, setAt, setText } from '@/domain/json/edit'
import type { JsonParseError, JsonValue } from '@/domain/json/parse'
import { describeStep } from '@/domain/plugins/step'
import { EXTENSION_PHASES } from '@/domain/templates/step'
import { applyUndeclared } from '@/domain/templates/step'
import { withCount } from '@/templates/rowIds'
import { JsonField } from '@/templates/JsonField'
import { Block, Labelled } from '@/templates/Labelled'
import { PickerField, TextRow } from '@/templates/Pickers'
import { PluginPropertiesForm } from '@/templates/PluginPropertiesForm'
import type { EditorProps } from '@/templates/TaskTemplateEditor'
import type { TemplateDraft } from '@/templates/useTemplateDraft'
import type { StepTemplate } from '@/domain/artifacts/types'

const MODELLED = ['id', 'task_type', 'output_namespace', 'plugin_properties', 'draft', 'extensions']

/** How the extensions list changed: the row at `from` moved to `to`, or the row at `from` was removed. */
type Reshape = { kind: 'move'; from: number; to: number } | { kind: 'remove'; from: number }

/** The index a row had at `index` before `change`, now: null when the row was removed. */
function indexAfter(index: number, change: Reshape): number | null {
  if (change.kind === 'remove') {
    if (index === change.from) return null
    return index > change.from ? index - 1 : index
  }
  if (index === change.from) return change.to
  if (change.from < change.to && index > change.from && index <= change.to) return index - 1
  if (change.from > change.to && index >= change.to && index < change.from) return index + 1
  return index
}

const text = (value: JsonValue | undefined): string => (typeof value === 'string' ? value : '')

function Extension({
  index,
  item,
  draft,
  onReshape,
}: {
  index: number
  item: JsonValue
  draft: TemplateDraft
  /** Called after the list's order or length changed. */
  onReshape: (change: Reshape) => void
}) {
  const locked = useFieldsLocked()
  const { loaded, edit } = draft
  const n = index + 1
  const set = (member: string, next: JsonValue | undefined) =>
    edit((v) => setAt(v, ['extensions', index, member], next, loaded))
  const items = (v: JsonValue): JsonValue[] => {
    const list = getAt(v, ['extensions'])
    return Array.isArray(list) ? list : []
  }
  const move = (to: number) => {
    const refused = edit((v) => {
      const next = [...items(v)]
      next.splice(to, 0, ...next.splice(index, 1))
      return setAt(v, ['extensions'], next, loaded)
    })
    if (refused === null) onReshape({ kind: 'move', from: index, to })
  }
  const count = items(draft.draft).length
  return (
    <div
      role="group"
      aria-label={`Extension ${n}`}
      className="flex flex-col gap-3 rounded-(--radius-2) border border-(--gray-a5) p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <Text size="2" weight="medium">{`Extension ${n}`}</Text>
        <span className="flex gap-1">
          <IconButton
            type="button"
            size="1"
            variant="ghost"
            color="gray"
            aria-label={`Move extension ${n} up`}
            disabled={locked || index === 0}
            onClick={() => move(index - 1)}
          >
            <ArrowUpIcon />
          </IconButton>
          <IconButton
            type="button"
            size="1"
            variant="ghost"
            color="gray"
            aria-label={`Move extension ${n} down`}
            disabled={locked || index === count - 1}
            onClick={() => move(index + 1)}
          >
            <ArrowDownIcon />
          </IconButton>
          <IconButton
            disabled={locked}
            type="button"
            size="1"
            variant="ghost"
            color="red"
            aria-label={`Remove extension ${n}`}
            onClick={() => {
              const refused = edit((v) =>
                setAt(
                  v,
                  ['extensions'],
                  items(v).filter((_, i) => i !== index),
                  loaded,
                ),
              )
              if (refused === null) onReshape({ kind: 'remove', from: index })
            }}
          >
            <Cross2Icon />
          </IconButton>
        </span>
      </div>
      {isJsonObject(item) ? (
        <>
          <TextRow
            name="id"
            pointer={`/extensions/${index}/id`}
            title="Id"
            value={text(item.id)}
            onCommit={(t) => set('id', t)}
          />
          <PickerField
            name="phase"
            pointer={`/extensions/${index}/phase`}
            title="Phase"
            value={text(item.phase)}
            options={EXTENSION_PHASES}
            onCommit={(t) => set('phase', t)}
          />
          <Labelled title="Properties" name="properties">
            <JsonField
              label="properties"
              pointer={`/extensions/${index}/properties`}
              value={item.properties}
              onChange={(next) => set('properties', next)}
              onError={(e) => draft.setJsonError(`/extensions/${index}/properties`, e)}
            />
          </Labelled>
        </>
      ) : (
        <JsonField
          label={`Extension ${n} value`}
          pointer={`/extensions/${index}`}
          value={item}
          onChange={(next) => edit((v) => setAt(v, ['extensions', index], next, loaded))}
          onError={(e) => draft.setJsonError(`/extensions/${index}`, e)}
        />
      )}
    </div>
  )
}

/**
 * A step template: its task type and output namespace, its `plugin_properties` from the plugin's descriptor, the draft
 * command, and its extensions. Members this editor doesn't model are edited as JSON.
 */
export function StepTemplateEditor({ workspace, artifact, draft }: EditorProps) {
  const locked = useFieldsLocked()
  const { draft: value, loaded, edit } = draft
  const extensionCount = Array.isArray(getAt(value, ['extensions']))
    ? (getAt(value, ['extensions']) as JsonValue[]).length
    : 0
  // A row is keyed by an id that moves with it, so the text of a field that doesn't parse stays in its row when the list
  // is reordered or a row before it is removed.
  const [rowIds, setRowIds] = useState<number[]>([])
  // A count that changes some other way (a row added, an edit undone) keeps the ids of the rows that were there.
  if (rowIds.length !== extensionCount) setRowIds(withCount(rowIds, extensionCount))
  // The errors of fields whose text doesn't parse are kept by pointer; they follow their rows once the list has settled.
  const reshaped = useRef<{ change: Reshape; errors: ReadonlyMap<string, JsonParseError> } | null>(null)
  const reshape = (change: Reshape) => {
    reshaped.current = { change, errors: draft.jsonErrors }
    setRowIds((ids) => {
      const next = [...ids]
      if (change.kind === 'remove') next.splice(change.from, 1)
      else next.splice(change.to, 0, ...next.splice(change.from, 1))
      return next
    })
  }
  const { setJsonError } = draft
  useEffect(() => {
    const pending = reshaped.current
    if (pending === null) return
    reshaped.current = null
    const moved: [string, JsonParseError][] = []
    for (const [pointer, error] of pending.errors) {
      const match = /^\/extensions\/(\d+)(\/.*)?$/.exec(pointer)
      if (match === null) continue
      setJsonError(pointer, null)
      const at = indexAfter(Number(match[1]), pending.change)
      if (at !== null) moved.push([`/extensions/${at}${match[2] ?? ''}`, error])
    }
    for (const [pointer, error] of moved) setJsonError(pointer, error)
  }, [rowIds, setJsonError])
  const step = isJsonObject(value) ? (value as unknown as StepTemplate) : ({ id: '' } as StepTemplate)
  const entry = describeStep(step, workspace.plugins).entry
  const outputNamespace = getAt(value, ['output_namespace'])
  const extensions = getAt(value, ['extensions'])
  const rest = isJsonObject(value)
    ? Object.fromEntries(Object.entries(value).filter(([key]) => !MODELLED.includes(key)))
    : {}
  const namespaceRule = entry?.descriptor.outputNamespace ?? null
  return (
    <div className="flex flex-col gap-5">
      <Labelled title="Id" name="id" hint="The id names the artifact in the manifest; it isn't edited here.">
        <Text size="2" className="font-mono [overflow-wrap:anywhere]">
          {text(getAt(value, ['id']))}
        </Text>
      </Labelled>
      <PickerField
        name="task_type"
        pointer="/task_type"
        title="Plugin"
        value={text(getAt(value, ['task_type']))}
        options={workspace.plugins.entries.map((e) => e.descriptor.taskType)}
        hint={entry === null ? undefined : entry.descriptor.title}
        onCommit={(t) => edit((v) => setText(v, ['task_type'], t, loaded))}
      />
      {!(namespaceRule === 'unused' && outputNamespace === undefined) && (
        <TextRow
          name="output_namespace"
          pointer="/output_namespace"
          title="Output namespace"
          value={text(outputNamespace)}
          required={namespaceRule === 'required'}
          hint={namespaceRule === 'required' ? 'The plugin requires one.' : undefined}
          onCommit={(t) => edit((v) => setText(v, ['output_namespace'], t, loaded))}
        />
      )}
      <Block title="Plugin properties">
        <PluginPropertiesForm
          workspace={workspace}
          step={artifact}
          value={value}
          loaded={loaded}
          edit={edit}
          onJsonError={draft.setJsonError}
        />
      </Block>
      <Block title="Draft">
        <TextRow
          name="draft.command"
          pointer="/draft/command"
          title="Draft command"
          value={text(getAt(value, ['draft', 'command']))}
          hint="The command that saves a draft. Setting it also needs an output namespace."
          onCommit={(t) => edit((v) => setText(v, ['draft', 'command'], t, loaded))}
        />
      </Block>
      <Block title="Extensions">
        {Array.isArray(extensions) ? (
          extensions.map((item, i) => (
            <Extension key={rowIds[i] ?? `new${i}`} index={i} item={item} draft={draft} onReshape={reshape} />
          ))
        ) : extensions === undefined || extensions === null ? (
          <Text size="1" color="gray">
            none
          </Text>
        ) : (
          <JsonField
            label="extensions"
            pointer="/extensions"
            value={extensions}
            onChange={(next) => edit((v) => setAt(v, ['extensions'], next, loaded))}
            onError={(e) => draft.setJsonError('/extensions', e)}
          />
        )}
        <div>
          <Button
            disabled={locked}
            type="button"
            size="1"
            variant="soft"
            onClick={() =>
              edit((v) => {
                const list = getAt(v, ['extensions'])
                const items = Array.isArray(list) ? list : []
                return setAt(
                  v,
                  ['extensions'],
                  [...items, { id: '', phase: EXTENSION_PHASES[0], properties: {} }],
                  loaded,
                )
              })
            }
          >
            <PlusIcon /> Add extension
          </Button>
        </div>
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
