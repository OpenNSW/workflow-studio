import { Badge, Code, Heading, Text } from '@radix-ui/themes'
import type { Artifact, ArtifactKind } from '@/domain/artifacts/types'
import type { ReferenceIndex } from '@/domain/references'
import { isJsonObject } from '@/domain/artifacts/parse'
import type { GraphNode } from '@/canvas/graph/workflowGraph'
import { FieldList, MappingTable, OtherFields, Section } from '@/canvas/inspectorParts'
import { otherFields, plainValue } from '@/canvas/fieldValues'

const CONFIG_BLOCKS = ['split_task', 'timer', 'signaling', 'batch_gateway', 'batch_join', 'parallel_join']

function nonEmptyObject(value: unknown): Record<string, unknown> | null {
  return isJsonObject(value) && Object.keys(value).length > 0 ? value : null
}

function TaskTemplate({ artifact, node, index }: { artifact: Artifact; node: GraphNode; index: ReferenceIndex }) {
  const pointer = `/nodes/${node.index}/task_template_id`
  const reference = index.outgoing(artifact.ref).find((r) => r.pointer === pointer)
  const target = reference?.target
  const found = target ? index.resolve(target.bundle, target.id, target.kind as ArtifactKind) : undefined
  return (
    <span className="flex flex-col items-start gap-1">
      <Code variant="ghost" className="break-all">
        {node.taskTemplateId}
      </Code>
      {reference !== undefined &&
        (found ? (
          <span className="flex flex-col items-start gap-1">
            <Badge color="green" variant="soft" size="1">
              {found.ref.kind}
            </Badge>
            <Text size="1" color="gray" className="break-all">
              {found.path}
            </Text>
          </span>
        ) : (
          <Badge color="amber" variant="soft" size="1">
            not found
          </Badge>
        ))}
    </span>
  )
}

/** A node: its identity, the task template it starts, its mappings, its config blocks and what else the file holds. */
export function NodeDetails({ artifact, node, index }: { artifact: Artifact; node: GraphNode; index: ReferenceIndex }) {
  const entry = node.node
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
      <FieldList
        rows={[
          { label: 'id', value: <Code variant="ghost">{node.id || '(no id)'}</Code> },
          { label: 'type', value: <Code variant="ghost">{node.type || '(no type)'}</Code> },
          ...(node.gatewayType === null
            ? []
            : [{ label: 'gateway_type', value: <Code variant="ghost">{node.gatewayType}</Code> }]),
          ...(typeof entry.name === 'string' ? [{ label: 'name', value: entry.name }] : []),
          ...(node.taskTemplateId === null
            ? []
            : [
                {
                  label: 'task_template_id',
                  value: <TaskTemplate artifact={artifact} node={node} index={index} />,
                },
              ]),
        ]}
      />
      {input !== null && <MappingTable title="Input mapping" mapping={input} />}
      {output !== null && <MappingTable title="Output mapping" mapping={output} />}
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
    </>
  )
}
