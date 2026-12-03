import { useFieldsLocked } from '@/ui/fieldLock'
import { useMemo, useState } from 'react'
import { Button, Checkbox, IconButton, Text, TextField } from '@radix-ui/themes'
import { Cross2Icon, PlusIcon } from '@radix-ui/react-icons'
import { isJsonObject } from '@/domain/artifacts/parse'
import { getAt, setAt, setList, setText } from '@/domain/json/edit'
import type { JsonValue } from '@/domain/json/parse'
import { buildReferenceIndex } from '@/domain/references'
import {
  actionItem,
  addSection,
  addState,
  removeSection,
  removeState,
  renameSection,
  setStateActions,
} from '@/domain/render/edit'
import { projectorChoices, stateChoices } from '@/domain/render/preview'
import { HANDLE_ELEMENTS } from '@/domain/render/vocabulary'
import {
  summarizeRenderConfig,
  type HandleSummary,
  type Raw,
  type RenderSummary,
  type SectionSummary,
  type StateSummary,
} from '@/domain/renderSummary'
import { artifactChoices } from '@/domain/templates/pickers'
import { escapePointer } from '@/domain/json/pointer'
import type { Refusal } from '@/ui/CommitField'
import { JsonField } from '@/templates/JsonField'
import { Block, Labelled } from '@/templates/Labelled'
import { PickerField, TextRow } from '@/templates/Pickers'
import { RenderPreview } from '@/templates/RenderPreview'
import { StringListField } from '@/templates/StringListField'
import type { EditorProps } from '@/templates/TaskTemplateEditor'

type JsonObject = { [k: string]: JsonValue }

const isRaw = (v: object): v is Raw => 'raw' in v
const text = (value: JsonValue | undefined): string => (typeof value === 'string' ? value : '')

interface Ctx extends EditorProps {
  /** Applies a whole-config edit (add, rename, remove). */
  change: (f: (config: JsonObject) => JsonObject) => Refusal | null
  states: readonly string[]
}

function Handle({
  ctx,
  section,
  handle,
  n,
  onReshape,
}: {
  ctx: Ctx
  section: SectionSummary
  handle: HandleSummary | Raw
  n: number
  /** Called after the handles list lost an item, so the rows after it start afresh. */
  onReshape: () => void
}) {
  const locked = useFieldsLocked()
  const { draft } = ctx
  const base = ['sections', section.key, 'handles', n - 1]
  const set = (member: string, next: string) => draft.edit((v) => setText(v, [...base, member], next, draft.loaded))
  const at = `${section.pointer}/handles/${n - 1}`
  return (
    <div
      role="group"
      aria-label={`Handle ${n}`}
      className="flex flex-col gap-2 rounded-(--radius-2) bg-(--gray-a2) p-2"
    >
      <div className="flex items-center justify-between">
        <Text size="1" weight="medium">{`Handle ${n}`}</Text>
        <IconButton
          disabled={locked}
          type="button"
          size="1"
          variant="ghost"
          color="red"
          aria-label={`Remove handle ${n} of ${section.key}`}
          onClick={() => {
            const list = getAt(draft.draft, ['sections', section.key, 'handles'])
            if (!Array.isArray(list)) return
            const refused = draft.edit((v) =>
              setAt(
                v,
                ['sections', section.key, 'handles'],
                list.filter((_, i) => i !== n - 1),
                draft.loaded,
              ),
            )
            if (refused === null) onReshape()
          }}
        >
          <Cross2Icon />
        </IconButton>
      </div>
      {isRaw(handle) ? (
        <JsonField
          label={`Handle ${n} value`}
          pointer={at}
          value={handle.raw}
          onChange={(next) => draft.edit((v) => setAt(v, base, next, draft.loaded))}
          onError={(e) => draft.setJsonError(at, e)}
        />
      ) : (
        <>
          <TextRow
            name="command"
            pointer={`${at}/command`}
            title="Command"
            value={text(handle.command)}
            onCommit={(t) => set('command', t)}
          />
          <TextRow
            name="label"
            pointer={`${at}/label`}
            title="Button label"
            value={text(handle.label)}
            onCommit={(t) => set('label', t)}
          />
          <PickerField
            name="element"
            pointer={`${at}/element`}
            title="Placement"
            value={text(handle.element)}
            options={HANDLE_ELEMENTS}
            onCommit={(t) => set('element', t)}
          />
        </>
      )}
    </div>
  )
}

function VisibleStates({ ctx, section }: { ctx: Ctx; section: SectionSummary }) {
  const locked = useFieldsLocked()
  const { draft } = ctx
  const when = section.visibleWhen
  const states = when !== null && !isRaw(when) && Array.isArray(when.states) ? when.states : []
  const path = ['sections', section.key, 'visibleWhen', 'states']
  const write = (next: JsonValue[]) => draft.edit((v) => setList(v, path, next, draft.loaded))
  const choices = [...new Set([...ctx.states, ...states.filter((s): s is string => typeof s === 'string')])]
  return (
    <Labelled title="Visible in states" name="visibleWhen.states" hint="None checked: shown in every state.">
      <div role="group" aria-label={`${section.key} visible in states`} className="flex flex-wrap gap-x-4 gap-y-1">
        {choices.map((state) => (
          <Text as="label" size="1" key={state} className="flex items-center gap-1">
            <Checkbox
              disabled={locked}
              checked={states.includes(state)}
              onCheckedChange={(on) => write(on === true ? [...states, state] : states.filter((s) => s !== state))}
            />
            {state}
          </Text>
        ))}
      </div>
    </Labelled>
  )
}

function Section({ ctx, section }: { ctx: Ctx; section: SectionSummary }) {
  const locked = useFieldsLocked()
  const { draft, workspace, artifact } = ctx
  const bundle = artifact.ref.bundle
  const base = ['sections', section.key]
  const set = (path: (string | number)[], next: string) =>
    draft.edit((v) => setText(v, [...base, ...path], next, draft.loaded))
  // A handle row is keyed by its place and this count, so removing a handle starts the rows after it afresh.
  const [rev, setRev] = useState(0)
  const when = section.visibleWhen
  const rawWhen = when !== null && isRaw(when)
  const handles = section.handles
  const projectors = useMemo(() => projectorChoices(workspace), [workspace])
  const templates = artifactChoices(workspace, bundle, 'generic_template', ['form', 'markdown']).map((c) => c.id)
  return (
    <div
      role="group"
      aria-label={`Section ${section.key}`}
      className="flex flex-col gap-3 rounded-(--radius-2) border border-(--gray-a5) p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <Text size="2" weight="bold" className="font-mono [overflow-wrap:anywhere]">
          {section.key}
        </Text>
        <Button
          disabled={locked}
          type="button"
          size="1"
          variant="soft"
          color="red"
          aria-label={`Remove section ${section.key}`}
          onClick={() => ctx.change((c) => removeSection(c, section.key))}
        >
          Remove
        </Button>
      </div>
      {section.value !== undefined ? (
        <JsonField
          label={`Section ${section.key} value`}
          pointer={section.pointer}
          value={section.value}
          onChange={(next) => draft.edit((v) => setAt(v, base, next, draft.loaded))}
          onError={(e) => draft.setJsonError(section.pointer, e)}
        />
      ) : (
        <>
          <TextRow
            name="key"
            pointer={`${section.pointer}/key`}
            title="Section key"
            value={section.key}
            onCommit={(t) => ctx.change((c) => renameSection(c, section.key, t))}
          />
          <PickerField
            name="templateId"
            pointer={`${section.pointer}/templateId`}
            title="Template"
            value={text(section.templateId)}
            options={templates}
            onCommit={(t) => set(['templateId'], t)}
          />
          <PickerField
            name="projector"
            pointer={`${section.pointer}/projector`}
            title="Projector"
            value={text(section.projector)}
            options={projectors}
            onCommit={(t) => set(['projector'], t)}
          />
          <TextRow
            name="dataKey"
            pointer={`${section.pointer}/dataKey`}
            title="Data key"
            value={text(section.dataKey)}
            onCommit={(t) => set(['dataKey'], t)}
          />
          <TextRow
            name="title"
            pointer={`${section.pointer}/title`}
            title="Title"
            value={text(section.title)}
            onCommit={(t) => set(['title'], t)}
          />
          {rawWhen ? (
            <Labelled title="Visibility" name="visibleWhen" hint="visibleWhen isn't an object; core ignores it.">
              <JsonField
                label={`${section.key} visibleWhen`}
                pointer={`${section.pointer}/visibleWhen`}
                value={when.raw}
                onChange={(next) => draft.edit((v) => setAt(v, [...base, 'visibleWhen'], next, draft.loaded))}
                onError={(e) => draft.setJsonError(`${section.pointer}/visibleWhen`, e)}
              />
            </Labelled>
          ) : (
            <>
              <VisibleStates ctx={ctx} section={section} />
              <TextRow
                name="requireDataKey"
                pointer={`${section.pointer}/visibleWhen/requireDataKey`}
                title="Needs data key"
                value={text(when?.requireDataKey)}
                onCommit={(t) => set(['visibleWhen', 'requireDataKey'], t)}
              />
              <TextRow
                name="requireClaim"
                pointer={`${section.pointer}/visibleWhen/requireClaim`}
                title="Needs claim"
                value={text(when?.requireClaim)}
                onCommit={(t) => set(['visibleWhen', 'requireClaim'], t)}
              />
            </>
          )}
          <Block title="Buttons">
            {handles !== null && isRaw(handles) ? (
              <JsonField
                label={`${section.key} handles`}
                pointer={`${section.pointer}/handles`}
                value={handles.raw}
                onChange={(next) => draft.edit((v) => setAt(v, [...base, 'handles'], next, draft.loaded))}
                onError={(e) => draft.setJsonError(`${section.pointer}/handles`, e)}
              />
            ) : (
              <>
                {(handles ?? []).map((handle, i) => (
                  <Handle
                    key={`${rev}:${i}`}
                    ctx={ctx}
                    section={section}
                    handle={handle}
                    n={i + 1}
                    onReshape={() => setRev((n) => n + 1)}
                  />
                ))}
                <div>
                  <Button
                    disabled={locked}
                    type="button"
                    size="1"
                    variant="soft"
                    aria-label={`Add handle to ${section.key}`}
                    onClick={() => {
                      const list = getAt(draft.draft, [...base, 'handles'])
                      const items = Array.isArray(list) ? list : []
                      draft.edit((v) =>
                        setAt(v, [...base, 'handles'], [...items, { command: '', label: '' }], draft.loaded),
                      )
                    }}
                  >
                    <PlusIcon /> Add button
                  </Button>
                </div>
              </>
            )}
          </Block>
        </>
      )}
    </div>
  )
}

function State({ ctx, state }: { ctx: Ctx; state: StateSummary }) {
  const locked = useFieldsLocked()
  const { draft } = ctx
  const actions = state.actions
  // The editor shows an action's command, or the action itself when it has none.
  const written = getAt(draft.draft, ['states', state.name, 'actions'])
  const shownActions: JsonValue[] =
    actions === null || isRaw(actions) || !Array.isArray(written) ? [] : written.map(actionItem)
  return (
    <div
      role="group"
      aria-label={`State ${state.name}`}
      className="flex flex-col gap-2 rounded-(--radius-2) border border-(--gray-a5) p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <Text size="2" weight="bold" className="font-mono">
          {state.name}
        </Text>
        <Button
          disabled={locked}
          type="button"
          size="1"
          variant="soft"
          color="red"
          aria-label={`Remove state ${state.name}`}
          onClick={() => ctx.change((c) => removeState(c, state.name))}
        >
          Remove
        </Button>
      </div>
      {state.value !== undefined ? (
        <JsonField
          label={`State ${state.name} value`}
          pointer={`/states/${escapePointer(state.name)}`}
          value={state.value}
          onChange={(next) => draft.edit((v) => setAt(v, ['states', state.name], next, draft.loaded))}
          onError={(e) => draft.setJsonError(`/states/${escapePointer(state.name)}`, e)}
        />
      ) : actions !== null && isRaw(actions) ? (
        <JsonField
          label={`${state.name} actions`}
          pointer={`/states/${escapePointer(state.name)}/actions`}
          value={actions.raw}
          onChange={(next) => draft.edit((v) => setAt(v, ['states', state.name, 'actions'], next, draft.loaded))}
          onError={(e) => draft.setJsonError(`/states/${escapePointer(state.name)}/actions`, e)}
        />
      ) : (
        <Labelled title="Commands that allow a button" name="actions">
          <StringListField
            label="actions"
            value={shownActions}
            movable={false}
            onChange={(next) => ctx.change((c) => setStateActions(c, state.name, next))}
          />
        </Labelled>
      )}
      {state.order !== undefined && (
        <Text size="1" color="gray">
          {`Section order is set in the file and kept as it is: ${JSON.stringify(state.order)}`}
        </Text>
      )}
    </div>
  )
}

function AddRow({
  label,
  button,
  list,
  onAdd,
}: {
  label: string
  button: string
  list?: readonly string[]
  onAdd: (key: string) => Refusal | null
}) {
  const locked = useFieldsLocked()
  const [key, setKey] = useState('')
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const listId = `${label.replace(/\s/g, '-')}-choices`
  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-2">
        <TextField.Root
          className="min-w-0 flex-1"
          size="2"
          aria-label={label}
          placeholder={label}
          readOnly={locked}
          value={key}
          list={list === undefined ? undefined : listId}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setKey(e.target.value)
            setRefusal(null)
          }}
        />
        <Button
          disabled={locked}
          type="button"
          size="2"
          variant="soft"
          onClick={() => {
            const refused = onAdd(key.trim())
            setRefusal(refused)
            if (refused === null) setKey('')
          }}
        >
          {button}
        </Button>
      </div>
      {list !== undefined && (
        <datalist id={listId}>
          {list.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
      )}
      {refusal !== null && (
        <Text size="1" color="red">
          {refusal.message}
        </Text>
      )}
    </div>
  )
}

/**
 * A render config: its title, type and files, its sections and its states, with a preview of what a person would see in
 * a chosen state beside them. Layouts and each state's `order` are kept as written and not edited.
 */
export function RenderConfigEditor({ workspace, artifact, draft }: EditorProps) {
  const { draft: value, loaded, edit } = draft
  const summary = useMemo(() => summarizeRenderConfig(value), [value])
  const index = useMemo(() => buildReferenceIndex(workspace), [workspace])
  const shape: RenderSummary | null = isRaw(summary) ? null : summary
  const states = useMemo(
    () => (shape === null ? [] : stateChoices(workspace, index, artifact.ref, shape)),
    [workspace, index, artifact.ref, shape],
  )
  const change = (f: (config: JsonObject) => JsonObject) =>
    edit((v) => {
      if (!isJsonObject(v)) return v
      return f(v)
    })
  const ctx: Ctx = { workspace, artifact, draft, change, states }
  if (shape === null) {
    return (
      <Block title="Render config">
        <Text size="2" color="amber">{`${artifact.ref.id} is not an object, so it can't be edited here.`}</Text>
      </Block>
    )
  }
  const sections = shape.sections
  const stateList = shape.states
  const files = getAt(value, ['files'])
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <TextRow
          name="title"
          pointer="/title"
          title="Title"
          value={text(shape.title)}
          onCommit={(t) => edit((v) => setText(v, ['title'], t, loaded))}
        />
        <TextRow
          name="type"
          pointer="/type"
          title="Type"
          value={text(shape.type)}
          onCommit={(t) => edit((v) => setText(v, ['type'], t, loaded))}
        />
        <Labelled title="Files" name="files">
          <StringListField
            label="files"
            value={Array.isArray(files) ? files : []}
            onChange={(next) => edit((v) => setList(v, ['files'], next, loaded))}
          />
        </Labelled>
        <Block title="Sections">
          {sections !== null && isRaw(sections) ? (
            <JsonField
              label="sections"
              pointer="/sections"
              value={sections.raw}
              onChange={(next) => edit((v) => setAt(v, ['sections'], next, loaded))}
              onError={(e) => draft.setJsonError('/sections', e)}
            />
          ) : (
            (sections ?? []).map((section) => <Section key={section.key} ctx={ctx} section={section} />)
          )}
          <AddRow label="New section key" button="Add section" onAdd={(key) => change((c) => addSection(c, key, {}))} />
        </Block>
        <Block title="States">
          {stateList !== null && isRaw(stateList) ? (
            <JsonField
              label="states"
              pointer="/states"
              value={stateList.raw}
              onChange={(next) => edit((v) => setAt(v, ['states'], next, loaded))}
              onError={(e) => draft.setJsonError('/states', e)}
            />
          ) : (
            (stateList ?? []).map((state) => <State key={state.name} ctx={ctx} state={state} />)
          )}
          <AddRow
            label="New state"
            button="Add state"
            list={states}
            onAdd={(state) => change((c) => addState(c, state))}
          />
        </Block>
      </div>
      <div className="min-w-0 self-start lg:sticky lg:top-28 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto">
        <RenderPreview workspace={workspace} bundle={artifact.ref.bundle} summary={shape} states={states} />
      </div>
    </div>
  )
}
