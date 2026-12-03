import { Button, Code, Text } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import { linkState, nodeDrill, referenceAt, type NodeDrill, type OpenTarget } from '@/domain/drilldown'
import type { ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import { isJsonObject } from '@/domain/artifacts/parse'
import { renameRegion } from '@/domain/workflowEdit/ops'
import type { CanvasSelection } from '@/canvas/graph/selection'
import type { GraphNode, WorkflowGraph } from '@/canvas/graph/workflowGraph'
import { CommitField } from '@/ui/CommitField'
import { FieldList, MappingTable as ReadOnlyMappingTable, OtherFields, Section } from '@/canvas/inspectorParts'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { MappingTable } from '@/canvas/inspector/MappingTable'
import { NodeEditFields } from '@/canvas/inspector/NodeEditFields'
import { otherFields, plainValue } from '@/canvas/fieldValues'
import { ReferenceLink } from '@/task/ReferenceLink'
import { StepInspector } from '@/task/StepInspector'
import { CreateTemplateButton } from '@/templates/CreateTemplateButton'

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
        onOpen={onOpen}
        openButton={drill.kind === 'workflow'}
      />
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

/** A region the inspected node starts, with what the inspector offers for it. */
export interface NodeRegion {
  name: string
  tasks: number
  gateways: number
  collapsed: boolean
  onToggle: () => void
}

const TEMPLATE_LABEL: Record<NodeDrill['kind'], string> = {
  task: 'Task',
  step: 'Step',
  workflow: 'Workflow',
  runtime: 'Template',
  none: 'Template',
}

/**
 * What a branch with no condition means: an exclusive or batch split tries its branches in order, so it is the one taken
 * when no other is; a parallel split takes every branch; an edge into a join has no condition to speak of.
 */
function branchCondition(condition: string | null, gatewayType: string | null, incoming: boolean): string {
  if (condition !== null) return condition
  if (incoming || gatewayType === 'PARALLEL_SPLIT') return 'Always'
  return 'Otherwise'
}

/** The edges that leave a gateway, or enter a join, in file order, each a button that selects the edge. */
function Branches({
  node,
  graph,
  titles,
  onSelect,
}: {
  node: GraphNode
  graph: WorkflowGraph
  titles: ReadonlyMap<number, string>
  onSelect: (s: CanvasSelection) => void
}) {
  const incoming = node.gatewayType?.endsWith('_JOIN') === true
  const edges = graph.edges.filter((e) => (incoming ? e.target : e.source) === node.index)
  if (edges.length === 0) return null
  const title = (index: number) => titles.get(index) ?? graph.nodeAt(index)?.label ?? ''
  return (
    <Section title={incoming ? 'Incoming branches' : 'Branches'}>
      <ol aria-label={incoming ? 'Incoming branches' : 'Branches'} className="m-0 flex list-none flex-col gap-1 p-0">
        {edges.map((edge, i) => {
          const other = title(incoming ? edge.source : edge.target)
          const condition = branchCondition(edge.condition, node.gatewayType, incoming)
          return (
            <li key={edge.index}>
              <button
                type="button"
                aria-label={`Branch ${i + 1}: ${other} — ${condition}`}
                onClick={() => onSelect({ element: 'edge', index: edge.index, id: edge.id })}
                className="flex w-full cursor-pointer flex-col gap-0.5 rounded-(--radius-2) border border-(--gray-a5) bg-transparent px-2.5 py-1.5 text-left hover:bg-(--accent-a3)"
              >
                <span className="text-(length:--font-size-2) leading-tight">{`${i + 1}. ${incoming ? 'From ' : ''}${other}`}</span>
                <span className="font-mono text-(length:--font-size-1) break-words text-(--gray-11)">{condition}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </Section>
  )
}

/** A node: its identity, the task template it starts, its mappings, its config blocks and what else the file holds. */
export function NodeDetails({
  workspace,
  artifact,
  node,
  index,
  graph,
  titles,
  region,
  onSelect,
  onOpen,
  edit,
}: {
  workspace: Workspace
  artifact: Artifact
  node: GraphNode
  index: ReferenceIndex
  graph: WorkflowGraph
  /** What each node is called, by file index. */
  titles: ReadonlyMap<number, string>
  /** The region this node starts, if it starts one. */
  region: NodeRegion | null
  onSelect: (s: CanvasSelection) => void
  onOpen?: (t: OpenTarget) => void
  /** Turns the id, name, template and mappings into fields. */
  edit?: InspectorEditApi
}) {
  const entry = node.node
  const drill = nodeDrill(workspace, index, artifact, node.index)
  const step = drill.kind === 'step' ? drill.step : null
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
      {edit && <NodeEditFields node={node} edit={edit} templateLabel={TEMPLATE_LABEL[drill.kind]} />}
      {edit && (
        <CreateTemplateButton
          workspace={workspace}
          index={index}
          workflow={artifact}
          nodeIndex={node.index}
          edit={edit}
          onOpen={onOpen}
        />
      )}
      {region && (
        <Section title="Region">
          <Text size="2" color="gray">{`${region.tasks} ${region.tasks === 1 ? 'task' : 'tasks'} · ${region.gateways} ${
            region.gateways === 1 ? 'gateway' : 'gateways'
          }`}</Text>
          {edit && (
            <CommitField
              key={`node:${node.index}:region-name`}
              label="Region name"
              value={region.name}
              disabled={edit.regionsReadOnly}
              onCommit={(text) => edit.apply((s) => renameRegion(s, node.index, text))}
            />
          )}
          <div>
            <Button size="2" variant="soft" onClick={region.onToggle}>
              {region.collapsed ? 'Expand region' : 'Collapse region'}
            </Button>
          </div>
        </Section>
      )}
      {node.kind === 'GATEWAY' && <Branches node={node} graph={graph} titles={titles} onSelect={onSelect} />}
      <FieldList
        rows={[
          { label: 'type', value: <Code variant="ghost">{node.type || '(no type)'}</Code> },
          ...(node.gatewayType === null
            ? []
            : [{ label: 'gateway_type', value: <Code variant="ghost">{node.gatewayType}</Code> }]),
          ...(!edit && typeof entry.name === 'string' ? [{ label: 'name', value: entry.name }] : []),
          ...(node.taskTemplateId === null
            ? []
            : [
                {
                  label: TEMPLATE_LABEL[drill.kind],
                  hint: 'task_template_id',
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
                  <Code variant="ghost" className="[overflow-wrap:anywhere]">
                    {plainValue(block[field])}
                  </Code>
                ),
              }))}
            />
          </Section>
        )
      })}
      <OtherFields fields={otherFields(entry, shown)} />
      {step !== null && (
        <StepInspector
          workspace={workspace}
          index={index}
          step={step}
          onOpen={onOpen}
          onEdit={edit && onOpen ? () => onOpen({ screen: 'template', ref: step.ref, edit: true }) : undefined}
        />
      )}
    </>
  )
}
