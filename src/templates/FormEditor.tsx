import { useMemo, useState } from 'react'
import { Button, Callout, Code, Switch, Tabs, Text } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import { isJsonObject } from '@/domain/artifacts/parse'
import { getAt, setAt } from '@/domain/json/edit'
import type { JsonValue } from '@/domain/json/parse'
import { isStepperForm, readFormTemplate } from '@/domain/render/form'
import { sampleData } from '@/domain/render/sampleData'
import { firstSearchValue, staticDataLookup } from '@/domain/render/staticData'
import { FormBoundary } from '@/templates/FormBoundary'
import { JsonField } from '@/templates/JsonField'
import type { EditorProps } from '@/templates/TaskTemplateEditor'

type JsonObject = { [k: string]: JsonValue }

/** How long typing in the JSON pauses before the preview follows it. */
export const LIVE_PREVIEW_MS = 400

const PARTS = [
  { key: 'schema', label: 'Schema', pointer: '/schema' },
  { key: 'uiSchema', label: 'UI schema', pointer: '/uiSchema' },
] as const

type Form = { schema: JsonObject; uiSchema: JsonObject | null }

/**
 * A JSON Forms form: drawn as the trader portal draws it, on a card as wide as the portal's task page, with its schema and
 * UI schema as JSON beside it. The preview takes input; "Show validation" shows what the trader would see after pressing
 * Submit, "Sample data" fills each field with a plausible value, and "Reset" starts the form again. What is typed into
 * the preview is never saved. In edit mode the JSON can be changed, and the preview follows it as it is typed; while the
 * JSON doesn't parse, it shows the last form that did.
 */
export function FormEditor({ workspace, artifact, draft }: EditorProps) {
  const read = readFormTemplate(draft.draft)
  const [shown, setShown] = useState<Form | null>('problem' in read ? null : read)
  if (!('problem' in read) && (shown === null || shown.schema !== read.schema || shown.uiSchema !== read.uiSchema)) {
    setShown(read)
  }
  const form = 'problem' in read ? shown : read

  const bundle = artifact.ref.bundle
  const staticData = useMemo(() => staticDataLookup(workspace, bundle), [workspace, bundle])
  const [showErrors, setShowErrors] = useState(false)
  const [withSample, setWithSample] = useState(false)
  const [run, setRun] = useState(0)
  const schema = form?.schema ?? null
  const seed = useMemo(
    () =>
      // `run` starts the form again with a fresh seed.
      run >= 0 && withSample && schema !== null
        ? sampleData(schema, { searchValue: (x) => firstSearchValue(staticData, x) })
        : {},
    [run, withSample, schema, staticData],
  )

  const unparsed = PARTS.filter((p) => draft.jsonErrors.has(p.pointer))
  const title = getAt(draft.draft, ['title'])
  return (
    <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(24rem,38%)]">
      <section aria-label="Form preview" className="flex min-w-0 flex-col gap-3">
        <div role="toolbar" aria-label="Preview controls" className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Text as="label" size="2" className="flex items-center gap-2">
            <Switch size="1" checked={showErrors} onCheckedChange={setShowErrors} />
            Show validation
          </Text>
          <Text as="label" size="2" className="flex items-center gap-2">
            <Switch
              size="1"
              checked={withSample}
              onCheckedChange={(on) => {
                setWithSample(on)
                setRun((n) => n + 1)
              }}
            />
            Sample data
          </Text>
          <Button
            type="button"
            size="1"
            variant="soft"
            color="gray"
            onClick={() => {
              setShowErrors(false)
              setRun((n) => n + 1)
            }}
          >
            Reset
          </Button>
          <Text size="1" color="gray">
            What you type here stays in the preview and is never saved.
          </Text>
        </div>
        {unparsed.length > 0 && (
          <Callout.Root color="amber" size="1">
            <Callout.Icon>
              <ExclamationTriangleIcon />
            </Callout.Icon>
            <Callout.Text>
              {`The ${unparsed.map((p) => p.label).join(' and ')} doesn’t parse, so the preview shows the last form that did.`}
            </Callout.Text>
          </Callout.Root>
        )}
        {'problem' in read && (
          <Callout.Root color="amber" size="1">
            <Callout.Icon>
              <ExclamationTriangleIcon />
            </Callout.Icon>
            <Callout.Text>{`This file isn’t a form: ${read.problem}.`}</Callout.Text>
          </Callout.Root>
        )}
        <div className="rounded-(--radius-4) bg-(--gray-2) px-4 py-6 sm:px-6">
          <div className={`mx-auto w-full ${isStepperForm(form?.uiSchema) ? 'max-w-5xl' : 'max-w-3xl'}`}>
            {form !== null && (
              <FormBoundary
                schema={form.schema}
                uiSchema={form.uiSchema}
                readonly={false}
                seed={seed}
                showErrors={showErrors}
                onShowErrors={() => setShowErrors(true)}
                staticData={staticData}
                framed
              />
            )}
          </div>
        </div>
      </section>
      <aside aria-label="Form JSON" className="flex min-w-0 flex-col gap-3 self-start xl:sticky xl:top-24">
        {typeof title === 'string' && (
          <Text size="2" className="[overflow-wrap:anywhere]">
            <Code variant="ghost" color="gray">
              title
            </Code>{' '}
            {title}
          </Text>
        )}
        <Tabs.Root defaultValue="schema">
          <Tabs.List size="1">
            {PARTS.map((p) => (
              <Tabs.Trigger key={p.key} value={p.key}>
                {draft.jsonErrors.has(p.pointer) ? `${p.label} ⚠` : p.label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {PARTS.map((p) => (
            // Every tab stays mounted, so JSON being typed in one isn't lost on switching to the other.
            <Tabs.Content key={p.key} value={p.key} forceMount className="pt-3 data-[state=inactive]:hidden">
              <JsonField
                label={p.label}
                pointer={p.pointer}
                value={isJsonObject(draft.draft) ? draft.draft[p.key] : undefined}
                onChange={(next) => draft.edit((v) => setAt(v, [p.key], next, draft.loaded))}
                onError={(e) => draft.setJsonError(p.pointer, e)}
                liveMs={LIVE_PREVIEW_MS}
                maxRows={40}
              />
            </Tabs.Content>
          ))}
        </Tabs.Root>
      </aside>
    </div>
  )
}
