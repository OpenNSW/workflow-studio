import { Button, Code, Heading, Text } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import { linkState, nodeDrill, referenceAt, type NodeDrill, type OpenTarget } from '@/domain/drilldown'
import type { ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import { isJsonObject } from '@/domain/artifacts/parse'
import type { GraphNode } from '@/canvas/graph/workflowGraph'
import { FieldList, MappingTable as ReadOnlyMappingTable, OtherFields, Section } from '@/canvas/inspectorParts'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { MappingTable } from '@/canvas/inspector/MappingTable'
import { NodeEditFields } from '@/canvas/inspector/NodeEditFields'
import { otherFields, plainValue } from '@/canvas/fieldValues'
import { ReferenceLink } from '@/task/ReferenceLink'
import { StepInspector } from '@/task/StepInspector'

const CONFIG_BLOCKS = ['split_task', 'timer', 'signaling', 'batch_gateway', 'batch_join', 'parallel_join']

function nonEmptyObject(value: unknown): Record<string, unknown> | null {
  return isJsonObject(value) && Object.keys(value).length > 0 ? value : null
}

/** The template or workflow a node names, and what opening the node leads to. */
function Target({
  workspace,
  artifact,
  node,
  index,
  drill,
  onOpen,
}: {
  workspace: Workspace
  artifact: Artifact
  node: GraphNode
  index: ReferenceIndex
  drill: NodeDrill
  onOpen?: (t: OpenTarget) => void
}) {
  const reference = referenceAt(index, artifact.ref, `/nodes/${node.index}/task_template_id`)
  // A resolved link carries its own button; one that failed to load has none, so the node offers it.
  const brokenWorkflow =
    drill.kind === 'workflow' && drill.open !== null && reference !== undefined
      ? linkState(workspace, reference).state === 'broken'
        ? drill.open
        : null
      : null
  return (
    <span className="flex flex-col items-start gap-2">
      <ReferenceLink
        workspace={workspace}
        reference={reference}
        value={node.taskTemplateId}
        onOpen={drill.kind === 'workflow' ? onOpen : undefined}
      />
      {onOpen && drill.kind === 'task' && (
        <Button
          size="1"
          variant="soft"
          aria-label={`Open task ${drill.reference.targetId}`}
          onClick={() => onOpen(drill.open)}
        >
          Open task
        </Button>
      )}
      {onOpen && brokenWorkflow && (
        <Button
          size="1"
          variant="soft"
          aria-label={`Open workflow ${reference?.targetId ?? ''}`}
          onClick={() => onOpen(brokenWorkflow)}
        >
          Open workflow
        </Button>
      )}
    </span>
  )
}

/** A node: its identity, the task template it starts, its mappings, its config blocks and what else the file holds. */
export function NodeDetails({
  workspace,
  artifact,
  node,
  index,
  onOpen,
  edit,
}: {
  workspace: Workspace
  artifact: Artifact
  node: GraphNode
  index: ReferenceIndex
  onOpen?: (t: OpenTarget) => void
  /** Turns the id, name, template and mappings into fields. */
  edit?: InspectorEditApi
}) {
  const entry = node.node
  const drill = nodeDrill(workspace, index, artifact, node.index)
  const input = nonEmptyObject(entry.input_mapping)
  const output = nonEmptyObject(entry.output_mapping)
  const blocks = CONFIG_BLOCKS.filter((key) => nonEmptyObject(entry[key]) !== null)
  const shown = [
    ...(typeof entry.id === 'string' ? ['id'] : []),
    ...(typeof entry.type === 'string' ? ['type'] : []),
    ...(node.gatewayType === null ? [] : ['gateway_type']),
    ...(typeof entry.name === 'string' ? ['name'] : []),
    ...(node.taskTemplateId === null ? [] : ['task_template_id']),
    ...(input === null ? [] : ['input_mapping']),
    ...(output === null ? [] : ['output_mapping']),
    ...blocks,
  ]
  return (
    <>
      <div className="flex flex-col gap-1">
        <Text size="1" color="gray" weight="medium">
          Node
        </Text>
        <Heading as="h2" size="4">
          {node.label}
        </Heading>
      </div>
      {edit && <NodeEditFields node={node} edit={edit} />}
      <FieldList
        rows={[
          ...(edit ? [] : [{ label: 'id', value: <Code variant="ghost">{node.id || '(no id)'}</Code> }]),
          { label: 'type', value: <Code variant="ghost">{node.type || '(no type)'}</Code> },
          ...(node.gatewayType === null
            ? []
            : [{ label: 'gateway_type', value: <Code variant="ghost">{node.gatewayType}</Code> }]),
          ...(!edit && typeof entry.name === 'string' ? [{ label: 'name', value: entry.name }] : []),
          ...(node.taskTemplateId === null
            ? []
            : [
                {
                  label: 'task_template_id',
                  value: (
                    <Target
                      workspace={workspace}
                      artifact={artifact}
                      node={node}
                      index={index}
                      drill={drill}
                      onOpen={onOpen}
                    />
                  ),
                },
              ]),
        ]}
      />
      {drill.kind === 'runtime' && (
        <Text size="2" color="gray">
          The workflows this split starts are known only at run time.
        </Text>
      )}
      {edit && (node.kind === 'TASK' || entry.input_mapping !== undefined) && (
        <MappingTable node={node} member="input_mapping" edit={edit} />
      )}
      {edit && (node.kind === 'TASK' || entry.output_mapping !== undefined) && (
        <MappingTable node={node} member="output_mapping" edit={edit} />
      )}
      {!edit && input !== null && <ReadOnlyMappingTable title="Input mapping" mapping={input} />}
      {!edit && output !== null && <ReadOnlyMappingTable title="Output mapping" mapping={output} />}
      {blocks.map((key) => {
        const block = nonEmptyObject(entry[key]) ?? {}
        return (
          <Section key={key} title={key}>
            <FieldList
              rows={Object.keys(block).map((field) => ({
                label: field,
                value: (
                  <Code variant="ghost" className="break-all">
                    {plainValue(block[field])}
                  </Code>
                ),
              }))}
            />
          </Section>
        )
      })}
      <OtherFields fields={otherFields(entry, shown)} />
      {drill.kind === 'step' && drill.step !== null && (
        <StepInspector workspace={workspace} index={index} step={drill.step} onOpen={onOpen} />
      )}
    </>
  )
}
