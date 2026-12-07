import type { Artifact, WorkflowEdge, WorkflowNode } from '@/domain/artifacts/types'
import type { Problem, RuleSource, Severity } from '@/domain/validation/problem'

interface FixedRule {
  severity: Severity
  source: RuleSource
}

/** A rule whose severity and source come from the plugin's descriptor: an error when the plugin parks on it. */
interface DescriptorRule {
  from: 'descriptor'
}

type Rule = FixedRule | DescriptorRule

const rule = (severity: Severity, repo: RuleSource['repo'], file: string, symbol: string): FixedRule => ({
  severity,
  source: { repo, file, symbol },
})

const WORKFLOW = 'workflow/workflow.go'
const BATCH = 'workflow/batch_validate.go'
const PARALLEL = 'workflow/parallel_validate.go'
const SPLIT = 'workflow/dynamic_split.go'
const MANAGER = 'taskflow/orchestrator/manager.go'
const RENDERER = 'taskflow/renderer/zoneview/renderer.go'
const ASSEMBLER = 'uiprojector/assembler.go'
const STUDIO = 'docs/domain.md'

const region = (): FixedRule => rule('error', 'core', BATCH, 'validateGatewayRegion')
const FROM_DESCRIPTOR: DescriptorRule = { from: 'descriptor' }

/**
 * Every rule the validator applies: its severity and the core or host code it mirrors. Core is at the revision named in
 * `docs/domain.md`; host paths are in nsw-srilanka.
 */
export const RULES = {
  load_error: rule('error', 'core', 'artifact/adapter/workflowdef/workflowdef.go', 'Parse'),
  core_parse_refusal: rule('error', 'core', 'artifact/adapter/tasktemplate/tasktemplate.go', 'Parse'),
  wrong_json_type: rule('error', 'core', 'workflow/dsl.go', 'WorkflowDefinition'),
  empty_id: rule('error', 'core', WORKFLOW, 'buildIndexes'),
  duplicate_node_id: rule('error', 'core', WORKFLOW, 'buildIndexes'),
  duplicate_edge_id: rule('error', 'core', WORKFLOW, 'edgeTokens'),
  edge_missing_node: rule('error', 'core', WORKFLOW, 'GraphInterpreterWorkflow'),
  no_start: rule('error', 'core', WORKFLOW, 'findStartNode'),
  extra_start: rule('warning', 'core', WORKFLOW, 'findStartNode'),
  start_no_out_edge: rule('error', 'core', WORKFLOW, 'handleStartNode'),
  extra_out_edges: rule('warning', 'core', WORKFLOW, 'handleTaskNode, handleStartNode'),
  end_out_edges: rule('warning', 'core', WORKFLOW, 'handleEndNode'),
  unknown_node_type: rule('error', 'core', WORKFLOW, 'dispatchNodeHandler'),
  unknown_gateway_type: rule('error', 'core', WORKFLOW, 'handleGatewayNode'),
  out_edge_count: rule('error', 'core', WORKFLOW, 'handleTimerNode, handleGatewayNode'),
  split_no_out_edges: rule('error', 'core', BATCH, 'validateGatewayRegion'),
  exclusive_split_no_out_edges: rule('error', 'core', WORKFLOW, 'handleGatewayNode'),
  timer_duration: rule('error', 'core', WORKFLOW, 'handleTimerNode'),
  signaling_config: rule('error', 'core', 'workflow/signaling.go', 'handleSignalingNode'),
  split_task_config: rule('error', 'core', SPLIT, 'handleSplitTaskNode'),
  split_mode_unknown: rule('warning', 'core', SPLIT, 'spawnChildWorkflows'),
  split_failure_mode: rule('warning', 'core', SPLIT, 'monitorChildWorkflows'),
  split_workflow_missing: rule('error', 'core', SPLIT, 'spawnChildWorkflows'),
  join_gateway_missing: rule('error', 'core', BATCH, 'ValidateBatchGateways'),
  merge_by_id_invalid: rule('error', 'core', PARALLEL, 'ValidateParallelGateways'),
  batch_join_mappings: rule('error', 'core', BATCH, 'ValidateBatchGateways'),
  batch_split_mapping: rule('error', 'core', BATCH, 'validateBatchSplitMappings'),
  join_split_missing: rule('error', 'core', BATCH, 'ValidateBatchGateways'),
  split_join_missing: rule('error', 'core', BATCH, 'ValidateBatchGateways'),
  split_joins_multiple: rule('error', 'core', BATCH, 'ValidateBatchGateways'),
  region_end: region(),
  region_dead_end: region(),
  region_no_join: region(),
  region_nested_join: region(),
  region_entry: region(),
  join_entry: region(),
  empty_batch_split: rule('warning', 'core', 'workflow/batch_gateway.go', 'handleBatchSplitGateway'),
  ignored_condition: rule('warning', 'core', WORKFLOW, 'handleGatewayNode'),
  task_template_missing: rule('error', 'core', MANAGER, 'StartTask'),
  task_template_wrong_kind: rule('error', 'core', MANAGER, 'StartTask, StartTaskStep'),
  task_level_parallel: rule('error', 'core', MANAGER, 'StartTask'),
  task_level_child_workflow: rule('warning', 'studio', STUDIO, '§3.3 constraints on task-level workflows'),
  level_pin_contradicts: rule('warning', 'host', 'internal/bootstrap/app.go', 'task workflow registration'),
  workflow_missing: rule('error', 'core', MANAGER, 'StartTask'),
  render_config_missing: rule('error', 'core', MANAGER, 'StartTask'),
  task_type_missing: rule('error', 'core', MANAGER, 'StartTaskStep'),
  no_descriptor: rule('warning', 'core', MANAGER, 'StartTaskStep'),
  plugin_property: FROM_DESCRIPTOR,
  plugin_property_for_node: FROM_DESCRIPTOR,
  output_namespace_required: FROM_DESCRIPTOR,
  section_template_missing: rule('error', 'core', ASSEMBLER, 'Assemble'),
  projector_missing: rule('error', 'core', ASSEMBLER, 'Assemble'),
  projector_not_core: rule('warning', 'host', 'internal/bootstrap/app.go', 'projector registration'),
  order_ref_invalid: rule('error', 'core', RENDERER, 'resolveLayout'),
  layout_not_permutation: rule('warning', 'core', RENDERER, 'orderSlots'),
  check_failed: rule('error', 'studio', 'src/domain/validation/saveGate.ts', 'tnswSaveCheck'),
} as const satisfies Record<string, Rule>

export type RuleCode = keyof typeof RULES
type DescriptorCode = { [K in RuleCode]: (typeof RULES)[K] extends DescriptorRule ? K : never }[RuleCode]
export type FixedCode = Exclude<RuleCode, DescriptorCode>

/** The source of a step template's parse refusals; a task template's is the table's. */
export const STEP_PARSE_SOURCE: RuleSource = {
  repo: 'core',
  file: 'artifact/adapter/steptemplate/steptemplate.go',
  symbol: 'Parse',
}

/** Where a problem is, besides its artifact and pointer. */
export interface Place {
  pointer: string
  nodeId?: string
  nodeIndex?: number
  edgeId?: string
  edgeIndex?: number
}

/**
 * Whether a plugin property problem is an error: the plugin parks the task when its properties are invalid (`parks`) and
 * the problem is certain, not one that depends on inputs only known at run time.
 */
export function parksCertainly(parks: boolean, certain: boolean | undefined): boolean {
  return parks && certain !== false
}

/** The problem for rule `code` in `artifact`, with the table's severity and source unless `source` replaces the source. */
export function problemFor(
  artifact: Pick<Artifact, 'ref' | 'path'>,
  code: FixedCode,
  message: string,
  place: Place,
  source?: RuleSource,
): Problem {
  const rule = RULES[code]
  return {
    severity: rule.severity,
    code,
    message,
    artifact: artifact.ref,
    path: artifact.path,
    source: source ?? rule.source,
    ...place,
  }
}

/** What a plugin's descriptor says about a problem it causes. */
export interface DescriptorCause {
  /** The descriptor's `source`: the core file that runs the plugin. */
  source: string
  /** `propertiesInvalid` is `parks`. */
  parks: boolean
  /** False for a requirement the node's optional inputs may or may not cause. */
  certain?: boolean
  symbol?: string
}

/** The problem for a rule that depends on the plugin: an error when it parks on it (and the cause is certain), else a warning. */
export function descriptorProblem(
  artifact: Pick<Artifact, 'ref' | 'path'>,
  code: DescriptorCode,
  message: string,
  place: Place,
  cause: DescriptorCause,
): Problem {
  return {
    severity: parksCertainly(cause.parks, cause.certain) ? 'error' : 'warning',
    code,
    message,
    artifact: artifact.ref,
    path: artifact.path,
    source: { repo: 'core', file: cause.source, symbol: cause.symbol ?? 'plugin properties' },
    ...place,
  }
}

/** A workflow node's place: the entry at `/nodes/<index>`, or the member `sub` of it (`/type`). */
export function nodePlace(index: number, node: WorkflowNode, sub = ''): Place {
  const id = typeof node.id === 'string' && node.id !== '' ? { nodeId: node.id } : {}
  return { pointer: `/nodes/${index}${sub}`, nodeIndex: index, ...id }
}

/** A workflow edge's place: the entry at `/edges/<index>`, or the member `sub` of it (`/target_id`). */
export function edgePlace(index: number, edge: WorkflowEdge, sub = ''): Place {
  const id = typeof edge.id === 'string' && edge.id !== '' ? { edgeId: edge.id } : {}
  return { pointer: `/edges/${index}${sub}`, edgeIndex: index, ...id }
}
