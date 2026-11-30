import type { ReactNode } from 'react'
import { Badge, Button, Code, Heading, Text } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import type { JsonValue } from '@/domain/json/parse'
import { referenceAt, type OpenTarget } from '@/domain/drilldown'
import type { ReferenceIndex } from '@/domain/references'
import {
  summarizeRenderConfig,
  type HandleSummary,
  type Member,
  type Raw,
  type RenderSummary,
  type SectionSummary,
  type StateSummary,
} from '@/domain/renderSummary'
import type { Workspace } from '@/domain/workspace'
import { plainValue } from '@/canvas/fieldValues'
import { FieldList, OtherFields, Section } from '@/canvas/inspectorParts'
import { ArtifactNotices } from '@/task/ArtifactNotices'
import { ReferenceLink } from '@/task/ReferenceLink'
import { PathText } from '@/ui/PathText'

export interface RenderConfigSummaryProps {
  workspace: Workspace
  index: ReferenceIndex
  /** A generic template that loaded; it may not be a render config. */
  renderConfig: Artifact
  /** Without it the summary has no edit button. */
  onEdit?: () => void
  /** Makes each section's template id a link. */
  onOpen?: (t: OpenTarget) => void
}

const isRaw = (v: object): v is Raw => 'raw' in v

function Json({ value }: { value: JsonValue | undefined }) {
  return (
    <Code variant="ghost" size="2" className="[overflow-wrap:anywhere]">
      {value === undefined ? 'not set' : plainValue(value)}
    </Code>
  )
}

const otherRows = (other: Member[]) => other.map(([key, value]) => ({ key, json: plainValue(value) }))

function HandleLine({ handle }: { handle: HandleSummary | Raw }) {
  if (isRaw(handle)) return <Json value={handle.raw} />
  return (
    <span className="flex flex-wrap items-baseline gap-2">
      {handle.command !== undefined && (
        <Badge variant="outline" color="gray" size="1">
          {plainValue(handle.command)}
        </Badge>
      )}
      {handle.label !== undefined && <Text size="2">“{plainValue(handle.label)}”</Text>}
      {handle.element !== undefined && (
        <Badge variant="soft" color="gray" size="1">
          {plainValue(handle.element)}
        </Badge>
      )}
      {handle.other.map(([key, value]) => (
        <Text key={key} size="1" color="gray">
          {key} <Json value={value} />
        </Text>
      ))}
    </span>
  )
}

function Handles({ handles }: { handles: SectionSummary['handles'] }) {
  if (handles === null || (!isRaw(handles) && handles.length === 0)) {
    return (
      <Text size="2" color="gray">
        no handles
      </Text>
    )
  }
  if (isRaw(handles)) return <Json value={handles.raw} />
  return (
    <div className="flex flex-col gap-1">
      {handles.map((handle, i) => (
        <HandleLine key={i} handle={handle} />
      ))}
    </div>
  )
}

function Visibility({ when }: { when: NonNullable<SectionSummary['visibleWhen']> }) {
  if (isRaw(when)) return <Json value={when.raw} />
  return (
    <span className="flex flex-col gap-0.5">
      {when.states !== undefined && (
        <Text size="2">
          visible in: <Json value={when.states} />
        </Text>
      )}
      {when.requireDataKey !== undefined && (
        <Text size="2">
          needs data key <Json value={when.requireDataKey} />
        </Text>
      )}
      {when.requireClaim !== undefined && (
        <Text size="2">
          needs claim <Json value={when.requireClaim} />
        </Text>
      )}
      {when.other.map(([key, value]) => (
        <Text key={key} size="2">
          {key} <Json value={value} />
        </Text>
      ))}
    </span>
  )
}

interface Context {
  workspace: Workspace
  index: ReferenceIndex
  renderConfig: Artifact
  onOpen?: (t: OpenTarget) => void
}

function SectionItem({ section, context }: { section: SectionSummary; context: Context }) {
  const rows: { label: string; hint?: string; value: ReactNode }[] = []
  if (section.projector !== undefined)
    rows.push({ label: 'Shows', hint: 'projector', value: <Json value={section.projector} /> })
  if (section.templateId !== undefined) {
    rows.push({
      label: 'Template',
      hint: 'templateId',
      value: (
        <ReferenceLink
          workspace={context.workspace}
          reference={referenceAt(context.index, context.renderConfig.ref, `${section.pointer}/templateId`)}
          value={section.templateId}
          onOpen={context.onOpen}
          openButton={false}
        />
      ),
    })
  }
  if (section.dataKey !== undefined)
    rows.push({ label: 'Data key', hint: 'dataKey', value: <Json value={section.dataKey} /> })
  if (section.title !== undefined) rows.push({ label: 'title', value: <Json value={section.title} /> })
  if (section.visibleWhen !== null)
    rows.push({ label: 'Shown when', hint: 'visible', value: <Visibility when={section.visibleWhen} /> })
  rows.push({ label: 'Buttons', hint: 'handles', value: <Handles handles={section.handles} /> })
  return (
    <li aria-label={section.key} className="flex flex-col gap-2 rounded-(--radius-2) border border-(--gray-a5) p-3">
      <Text size="2" weight="medium" className="[overflow-wrap:anywhere]">
        {section.key}
      </Text>
      {section.value === undefined ? <FieldList rows={rows} /> : <Json value={section.value} />}
      <OtherFields fields={otherRows(section.other)} />
    </li>
  )
}

function StateItem({ state }: { state: StateSummary }) {
  const { actions } = state
  return (
    <li className="flex flex-col gap-1">
      <Text size="2" weight="medium">
        {state.name}
      </Text>
      {state.value !== undefined && <Json value={state.value} />}
      {actions !== null &&
        (isRaw(actions) ? (
          <Json value={actions.raw} />
        ) : (
          <span className="flex flex-wrap items-baseline gap-2">
            <Text size="2">actions</Text>
            {actions.map((action, i) => (
              <Json key={i} value={isRaw(action) ? action.raw : (action.command ?? plainValue(action.other))} />
            ))}
          </span>
        ))}
      {state.order !== undefined && (
        <Text size="2">
          order <Json value={state.order} />
        </Text>
      )}
      {state.other.length > 0 && <OtherFields fields={otherRows(state.other)} />}
    </li>
  )
}

function Files({ files }: { files: JsonValue }) {
  if (!Array.isArray(files)) return <Json value={files} />
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {files.map((file, i) => (
        <li key={`${i}\0${plainValue(file)}`}>
          <Json value={file} />
        </li>
      ))}
    </ul>
  )
}

function Summary({ summary, context }: { summary: RenderSummary; context: Context }) {
  const { sections, states } = summary
  const header: { label: string; value: ReactNode }[] = []
  if (summary.title !== undefined) header.push({ label: 'title', value: <Json value={summary.title} /> })
  if (summary.type !== undefined) header.push({ label: 'type', value: <Json value={summary.type} /> })
  if (summary.files !== undefined) header.push({ label: 'files', value: <Files files={summary.files} /> })
  return (
    <>
      <FieldList rows={header} />
      {sections !== null && (
        <Section title="Sections">
          {isRaw(sections) ? (
            <Json value={sections.raw} />
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {sections.map((section) => (
                <SectionItem key={section.key} section={section} context={context} />
              ))}
            </ul>
          )}
        </Section>
      )}
      {states !== null && (
        <Section title="States">
          {isRaw(states) ? (
            <Json value={states.raw} />
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {states.map((state) => (
                <StateItem key={state.name} state={state} />
              ))}
            </ul>
          )}
        </Section>
      )}
      <OtherFields fields={otherRows(summary.other.filter(([key]) => key !== 'id'))} />
    </>
  )
}

/** A render config as the renderer reads it: its title and files, its sections in file order, then its states. */
export function RenderConfigSummary({ workspace, index, renderConfig, onEdit, onOpen }: RenderConfigSummaryProps) {
  const model = renderConfig.model
  const content = model?.kind === 'generic_template' ? model.value : null
  const summary =
    model?.kind === 'generic_template' && model.shape === 'render_config'
      ? summarizeRenderConfig(content ?? null)
      : null
  return (
    <section aria-label="Render config" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <Text size="1" color="gray" weight="medium">
          Render config
        </Text>
        <Heading as="h2" size="4" className="[overflow-wrap:anywhere]">
          {renderConfig.ref.id}
        </Heading>
        <PathText path={renderConfig.path} copy />
      </div>
      <ArtifactNotices artifact={renderConfig} />
      {onEdit && summary !== null && !isRaw(summary) && (
        <div>
          <Button size="2" variant="soft" onClick={onEdit}>
            Edit render config
          </Button>
        </div>
      )}
      {summary === null || isRaw(summary) ? (
        <>
          <Text size="2" color="amber">
            {renderConfig.ref.id} is not a render config
          </Text>
          <Json value={summary === null ? content : summary.raw} />
        </>
      ) : (
        <Summary summary={summary} context={{ workspace, index, renderConfig, onOpen }} />
      )}
    </section>
  )
}
