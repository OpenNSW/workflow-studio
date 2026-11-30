import type { Artifact, WorkflowEdge, WorkflowNode } from '@/domain/artifacts/types'
import type { Problem, RuleSource, Severity } from '@/domain/validation/problem'

interface Rule {
  severity: Severity
  source: RuleSource
}

const rule = (severity: Severity, repo: RuleSource['repo'], file: string, symbol: string): Rule => ({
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

const region = (symbol = 'validateGatewayRegion'): Rule => rule('error', 'core', BATCH, symbol)

/**
 * Every rule the validator applies: its severity and the core or host code it mirrors. Core is at the revision named in
 * `docs/domain.md`; host paths are in nsw-srilanka.
 */
export const RULES = {
  load_error: rule('error', 'core', 'artifact/adapter', 'Parse'),
  core_parse_refusal: rule('error', 'core', 'taskflow/orchestrator', 'tasktemplate.Parse, steptemplate.Parse'),
  wrong_json_type: rule('error', 'core', 'workflow/dsl.go', 'WorkflowDefinition (json.Unmarshal)'),
  empty_id: rule('error', 'core', WORKFLOW, 'buildIndexes'),
  duplicate_node_id: rule('error', 'core', WORKFLOW, 'buildIndexes'),
  duplicate_edge_id: rule('error', 'core', 'workflow/parallel_gateway.go', 'edgeTokens'),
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
  timer_duration: rule('error', 'core', WORKFLOW, 'handleTimerNode'),
  signaling_config: rule('error', 'core', 'workflow/signaling.go', 'handleSignalingNode'),
  split_task_config: rule('error', 'core', SPLIT, 'handleSplitTaskNode'),
  split_mode_unknown: rule('warning', 'core', SPLIT, 'prepareBranches'),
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
  task_template_wrong_kind: rule('error', 'core', MANAGER, 'StartTask, StartSubTask'),
  task_level_parallel: rule('error', 'core', MANAGER, 'StartTask'),
  task_level_child_workflow: rule('warning', 'studio', STUDIO, '§3.3 constraints on task-level workflows'),
  level_pin_contradicts: rule('warning', 'host', 'internal/bootstrap/app.go', 'task workflow registration'),
  workflow_missing: rule('error', 'core', MANAGER, 'StartTask'),
  render_config_missing: rule('error', 'core', MANAGER, 'StartTask'),
  task_type_missing: rule('error', 'core', MANAGER, 'StartSubTask'),
  no_descriptor: rule('warning', 'core', MANAGER, 'StartSubTask'),
  plugin_property: rule('error', 'core', 'taskflow/plugins', 'plugin descriptor'),
  plugin_property_for_node: rule('error', 'core', 'taskflow/plugins', 'plugin descriptor'),
  output_namespace_required: rule('error', 'core', 'taskflow/plugins', 'plugin descriptor'),
  section_template_missing: rule('error', 'core', ASSEMBLER, 'Assemble'),
  projector_missing: rule('error', 'core', ASSEMBLER, 'Assemble'),
  projector_not_core: rule('warning', 'host', 'internal/bootstrap/app.go', 'projector registration'),
  order_ref_invalid: rule('error', 'core', RENDERER, 'resolveLayout'),
  layout_not_permutation: rule('warning', 'core', RENDERER, 'orderSlots'),
  check_failed: rule('error', 'studio', 'src/domain/validation/saveGate.ts', 'tnswSaveCheck'),
} as const satisfies Record<string, Rule>

export type RuleCode = keyof typeof RULES

/** Where a problem is, besides its artifact and pointer. */
export interface Place {
  pointer: string
  nodeId?: string
  nodeIndex?: number
  edgeId?: string
  edgeIndex?: number
}

/** The problem for rule `code` in `artifact`, with the rule's severity and source unless `override` changes them. */
export function problemFor(
  artifact: Pick<Artifact, 'ref' | 'path'>,
  code: RuleCode,
  message: string,
  place: Place,
  override: Partial<Pick<Problem, 'severity' | 'source'>> = {},
): Problem {
  const { severity, source } = RULES[code]
  return { severity, code, message, artifact: artifact.ref, path: artifact.path, source, ...place, ...override }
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
