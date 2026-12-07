import type { JsonValue } from '@/domain/json/parse'
import type { StoreErrorCode } from '@/shared/wire'

export type ArtifactKind =
  'workflow' | 'task_template' | 'subtask_template' | 'generic_template' | 'static_data' | 'html_template'

export interface ArtifactRef {
  bundle: string
  kind: string
  id: string
  version: string
}

export interface WorkflowNode {
  id: string
  type: string
  task_template_id?: string | null
  [extra: string]: unknown
}

export interface WorkflowEdge {
  id: string
  source_id: string
  target_id: string
  condition?: string | null
  [extra: string]: unknown
}

export interface WorkflowDefinition {
  id: string
  name?: string | null
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  [extra: string]: unknown
}

export interface TaskTemplate {
  id: string
  type?: string | null
  workflow_id?: string | null
  render_config_id?: string | null
  [extra: string]: unknown
}

export interface StepTemplate {
  id: string
  task_type?: string | null
  output_namespace?: string | null
  plugin_properties?: JsonValue
  [extra: string]: unknown
}

export interface RenderConfig {
  id?: string
  sections: Record<string, { templateId?: string; [extra: string]: unknown }>
  [extra: string]: unknown
}

export type GenericShape = 'render_config' | 'form' | 'markdown' | 'notification' | 'unknown'

export type ArtifactModel =
  | { kind: 'workflow'; value: WorkflowDefinition }
  | { kind: 'task_template'; value: TaskTemplate }
  | { kind: 'subtask_template'; value: StepTemplate }
  | { kind: 'generic_template'; shape: GenericShape; value: JsonValue }
  | { kind: 'static_data'; value: { data: JsonValue; [extra: string]: JsonValue } }
  | { kind: 'html_template'; text: string }
  | { kind: 'opaque_json'; value: JsonValue }
  | { kind: 'opaque_text'; text: string }

export interface LoadError {
  code:
    | StoreErrorCode
    | 'invalid_json'
    | 'duplicate_key'
    | 'invalid_artifact'
    | 'invalid_row'
    | 'invalid_layout'
    | 'duplicate_row'
    | 'format_config_invalid'
  message: string
  /** For a JSON parse error: what the parser reported (its error code, or the reason for `duplicate_key`), without the file and position. */
  parser?: string
  line?: number
  column?: number
}

/** `id_mismatch`: the file's `id` differs from its manifest row's. */
export type ArtifactWarningCode = 'id_mismatch'

export interface ArtifactWarning {
  code: ArtifactWarningCode
  message: string
  /** JSON pointer to the value the warning concerns. */
  pointer?: string
}

/** A rule of core's parse step that the file breaks. The file loads, and the studio won't write it until it is fixed. */
export interface ArtifactProblem {
  code: 'core_parse_refusal'
  message: string
  /** JSON pointer to the value the problem concerns. */
  pointer: string
}

export interface Artifact {
  ref: ArtifactRef
  /** Workspace-relative, e.g. `npqs/npqs_visual_sample_draw/workflow.json`. */
  path: string
  /** As written in the manifest row. */
  rowPath: string
  /** Null exactly when there is a load error. */
  model: ArtifactModel | null
  loadError: LoadError | null
  /** Problems that don't stop the file loading, e.g. an `id` that differs from the manifest row's. */
  warnings: ArtifactWarning[]
  /** Core parse refusals of a template that loaded; always empty when `model` is null. */
  problems: ArtifactProblem[]
  source: { text: string; etag: string } | null
}
