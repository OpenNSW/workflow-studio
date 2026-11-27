import { Badge, Code, Heading, Text } from '@radix-ui/themes'
import type { Artifact, ArtifactRef, WorkflowDefinition } from '@/domain/artifacts/types'
import { usedBy, type OpenTarget } from '@/domain/drilldown'
import type { ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { FieldList, OtherFields, Section } from '@/canvas/inspectorParts'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { WorkflowEditFields } from '@/canvas/inspector/WorkflowEditFields'
import { otherFields } from '@/canvas/fieldValues'
import { UsedByRow } from '@/task/UsedByRow'

const MODELLED = ['id', 'name', 'nodes', 'edges']

function levelBadge(level: string, pinned: boolean): string {
  if (pinned) return 'pinned'
  return level === 'macro' || level === 'task' ? 'inferred' : 'not pinned'
}

/** The workflow itself: where it lives, its level and why, its size, and what can't be drawn. */
export function WorkflowDetails({
  workspace,
  artifact,
  definition,
  graph,
  index,
  onOpen,
  shownBy,
  edit,
}: {
  workspace: Workspace
  artifact: Artifact
  definition: WorkflowDefinition
  graph: WorkflowGraph
  index: ReferenceIndex
  onOpen?: (t: OpenTarget) => void
  shownBy?: ArtifactRef
  /** Turns the name into a field. */
  edit?: InspectorEditApi
}) {
  const users = usedBy(index, artifact.ref).filter(
    (r) => !(shownBy && r.from.bundle === shownBy.bundle && r.from.id === shownBy.id),
  )
  const level = index.levelOf(artifact.ref)
  const name = typeof definition.name === 'string' && definition.name !== '' ? definition.name : null
  return (
    <>
      <div className="flex flex-col gap-1">
        <Text size="1" color="gray" weight="medium">
          Workflow
        </Text>
        <Heading as="h2" size="4">
          {name ?? artifact.ref.id}
        </Heading>
      </div>
      {edit && <WorkflowEditFields definition={definition} edit={edit} />}
      <FieldList
        rows={[
          { label: 'ID', value: <Code variant="ghost">{artifact.ref.id}</Code> },
          ...(edit || name === null ? [] : [{ label: 'Name', value: name }]),
          { label: 'Path', value: <Code variant="ghost">{artifact.path}</Code> },
          { label: 'Bundle', value: artifact.ref.bundle },
          {
            label: 'Level',
            value: (
              <span className="inline-flex items-center gap-2">
                {level.level}
                <Badge color={level.pinned ? 'indigo' : 'gray'} variant="soft" size="1">
                  {levelBadge(level.level, level.pinned)}
                </Badge>
              </span>
            ),
          },
          { label: 'Nodes', value: definition.nodes.length },
          { label: 'Edges', value: definition.edges.length },
        ]}
      />
      {level.reasons.length > 0 && (
        <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-(length:--font-size-1) text-(--gray-11)">
          {level.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {users.length > 0 && (
        <Section title="Used by">
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {users.map((reference) => (
              <li key={`${reference.from.bundle}\0${reference.from.id}\0${reference.from.version}`}>
                <UsedByRow workspace={workspace} reference={reference} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <OtherFields fields={otherFields(definition, MODELLED)} />
      {graph.cantDraw.length > 0 && (
        <Section title="Can’t draw">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {graph.cantDraw.map((entry) => (
              <li
                key={`${entry.element}${entry.index}`}
                className="rounded-(--radius-2) bg-(--amber-3) px-2.5 py-1.5 text-(length:--font-size-1) text-(--amber-12)"
              >
                {entry.element === 'edge'
                  ? `Edge ${entry.id || '(no id)'} (position ${entry.index}) names ${entry.missing
                      .map((m) => `${m.end} ${m.nodeId || '(no id)'}`)
                      .join(' and ')}, which no node has.`
                  : `Node ${entry.id || '(no id)'} (position ${entry.index}) repeats the id of the node at position ${entry.firstIndex}.`}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  )
}
