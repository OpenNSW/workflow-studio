import { useMemo, useState } from 'react'
import { Badge, Button, Heading, Text } from '@radix-ui/themes'
import { isJsonObject } from '@/domain/artifacts/parse'
import { readFormTemplate } from '@/domain/render/form'
import { previewRenderState, previewStates, type PreviewHandle, type PreviewSection } from '@/domain/render/preview'
import { staticDataLookup, type StaticDataLookup } from '@/domain/render/staticData'
import { CORE_PROJECTORS } from '@/domain/render/vocabulary'
import type { RenderSummary } from '@/domain/renderSummary'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { FormBoundary } from '@/templates/FormBoundary'

export interface RenderPreviewProps {
  workspace: Workspace
  /** The bundle the config's `templateId`s are looked up in. */
  bundle: string
  summary: RenderSummary
  /** The states the preview can show. */
  states: readonly string[]
}

function HandleButton({ handle }: { handle: PreviewHandle }) {
  const variant = handle.element === 'primary_action' ? 'solid' : handle.element === 'draft_action' ? 'outline' : 'soft'
  return (
    <Button type="button" size="2" variant={variant} title={handle.command}>
      {handle.label === '' ? handle.command : handle.label}
    </Button>
  )
}

function Note({ children }: { children: string }) {
  return (
    <Text size="1" color="amber">
      {children}
    </Text>
  )
}

/** What a section shows: its form, its markdown, or why neither can be drawn. */
function SectionBody({
  workspace,
  bundle,
  section,
  staticData,
}: {
  workspace: Workspace
  bundle: string
  section: PreviewSection
  staticData: StaticDataLookup
}) {
  const { projector, templateId } = section
  if (projector !== null && !(CORE_PROJECTORS as readonly string[]).includes(projector)) {
    return <Note>{`${projector}: not core's; the host must register it`}</Note>
  }
  if (projector !== null && projector !== 'FORM' && projector !== 'MARKDOWN') {
    return (
      <Text size="1" color="gray">
        {`${projector} sections have no template to preview.`}
      </Text>
    )
  }
  if (templateId === null) return <Note>no templateId</Note>
  const template = findArtifact(workspace, { bundle, kind: 'generic_template', id: templateId })
  const model = template?.model
  if (model?.kind !== 'generic_template' || (model.shape !== 'form' && model.shape !== 'markdown')) {
    return <Note>{`template not found: ${templateId}`}</Note>
  }
  if (model.shape === 'markdown') {
    const text = isJsonObject(model.value) && typeof model.value.template === 'string' ? model.value.template : ''
    return (
      <>
        <pre className="m-0 overflow-x-auto rounded-(--radius-2) bg-(--gray-a3) p-2 text-(length:--font-size-1) whitespace-pre-wrap">
          {text}
        </pre>
        <Text size="1" color="gray">
          Go templates are shown as written, not run.
        </Text>
      </>
    )
  }
  const form = readFormTemplate(model.value)
  if ('problem' in form) return <Note>{`This form can’t be previewed: ${form.problem}`}</Note>
  return (
    <FormBoundary
      schema={form.schema}
      uiSchema={form.uiSchema}
      readonly={section.handles.length === 0}
      staticData={staticData}
    />
  )
}

function SectionArticle({
  workspace,
  bundle,
  section,
  staticData,
}: {
  workspace: Workspace
  bundle: string
  section: PreviewSection
  staticData: StaticDataLookup
}) {
  return (
    <article
      aria-label={section.key}
      className="flex flex-col gap-2 rounded-(--radius-2) border border-(--gray-a5) p-3"
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <Heading as="h4" size="3">
          {section.title ?? section.key}
        </Heading>
        {section.projector !== null && (
          <Badge variant="soft" color="gray" size="1">
            {section.projector}
          </Badge>
        )}
        {section.needsDataKey !== null && (
          <Badge variant="soft" color="amber" size="1">{`needs data key: ${section.needsDataKey}`}</Badge>
        )}
        {section.needsClaim !== null && (
          <Badge variant="soft" color="amber" size="1">{`needs claim: ${section.needsClaim}`}</Badge>
        )}
      </div>
      <SectionBody workspace={workspace} bundle={bundle} section={section} staticData={staticData} />
      {section.handles.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {section.handles.map((handle, i) => (
            <HandleButton key={`${handle.command}:${i}`} handle={handle} />
          ))}
        </div>
      )}
    </article>
  )
}

/**
 * What a person would see in the task state chosen here: the sections core would show, in its order, with their forms and
 * the buttons the state allows. It follows the draft, so an edit shows at once.
 */
export function RenderPreview({ workspace, bundle, summary, states }: RenderPreviewProps) {
  const shown = useMemo(() => previewStates(summary, states), [summary, states])
  const [chosen, setChosen] = useState('PENDING_USER')
  const state = shown.includes(chosen) ? chosen : (shown[0] ?? '')
  const preview = useMemo(() => previewRenderState(summary, state), [summary, state])
  const staticData = useMemo(() => staticDataLookup(workspace, bundle), [workspace, bundle])
  if (shown.length === 0) {
    return (
      <section aria-label="Preview" className="flex min-w-0 flex-col gap-3">
        <Heading as="h3" size="3">
          Preview
        </Heading>
        <Text size="2" color="gray">
          No section is visible in any state.
        </Text>
      </section>
    )
  }
  return (
    <section aria-label="Preview" className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center gap-3">
        <Heading as="h3" size="3">
          Preview
        </Heading>
        <select
          aria-label="Preview state"
          value={state}
          onChange={(e) => setChosen(e.target.value)}
          className="h-8 rounded-(--radius-2) border border-(--gray-7) bg-(--color-surface) px-2 text-(length:--font-size-2)"
        >
          {shown.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {!preview.ok ? (
        <Text size="2" color="red">
          {preview.message}
        </Text>
      ) : (
        preview.sections.map((section) => (
          <SectionArticle
            key={section.key}
            workspace={workspace}
            bundle={bundle}
            section={section}
            staticData={staticData}
          />
        ))
      )}
    </section>
  )
}
