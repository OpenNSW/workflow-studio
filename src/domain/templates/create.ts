import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import type { PrepareStep } from '@/domain/change'
import type { JsonValue } from '@/domain/json/parse'
import { referenceAt, targetOf } from '@/domain/drilldown'
import { prepareEditorMetaSave } from '@/domain/editorMeta'
import type { CatalogueEntry } from '@/domain/plugins/catalogue'
import type { ReferenceIndex } from '@/domain/references'
import { newWorkflowParts } from '@/domain/workflowEdit/create'
import { prepareCreateArtifacts, type Workspace } from '@/domain/workspace'
import { prefillProperties } from '@/domain/templates/step'

/**
 * What a node without a usable template offers. Null unless the node is a `TASK` whose `task_template_id` is absent, not
 * a string, or names nothing: no reference target, and no load-error artifact found by `targetOf`. Otherwise `'step'`
 * when the workflow's level is `task`, else `'task'`; `unknown` and `conflict` read as macro.
 */
export function createActionFor(
  ws: Workspace,
  index: ReferenceIndex,
  workflow: Artifact,
  nodeIndex: number,
): 'task' | 'step' | null {
  if (workflow.model?.kind !== 'workflow') return null
  const node = workflow.model.value.nodes[nodeIndex]
  if (node?.type !== 'TASK') return null
  if (typeof node.task_template_id === 'string') {
    const reference = referenceAt(index, workflow.ref, `/nodes/${nodeIndex}/task_template_id`)
    if (reference !== undefined && targetOf(ws, reference) !== undefined) return null
  }
  return index.levelOf(workflow.ref).level === 'task' ? 'step' : 'task'
}

/** `inspect_goods` becomes `inspect-goods`: lower case, with each run of `_` and white space turned into `-`. */
export function defaultTaskId(nodeId: string): string {
  return nodeId.toLowerCase().replace(/[_\s]+/g, '-')
}

export interface NewTaskInput {
  bundle: string
  /** The macro workflow whose node gets the new task; the files default to a folder beside its file. */
  macro: ArtifactRef
  id: string
  /** Relative to the bundle. */
  folder: string
  type: string
  title: string
}

/** One create part (task template, workflow, render config, in that order), then the new workflow's layout part. */
export function createTaskSteps(input: NewTaskInput): PrepareStep[] {
  const { bundle, id, folder } = input
  const renderId = `${id}:render`
  const { value, meta } = newWorkflowParts(id, 'task')
  const workflowRef: ArtifactRef = { bundle, kind: 'workflow', id, version: '' }
  return [
    (ws) =>
      prepareCreateArtifacts(ws, [
        {
          bundle,
          id,
          kind: 'task_template',
          path: `${folder}/task_template.json`,
          value: { id, type: input.type, workflow_id: id, render_config_id: renderId, read: { roles: [] } },
        },
        { bundle, id, kind: 'workflow', path: `${folder}/workflow.json`, value },
        {
          bundle,
          id: renderId,
          kind: 'generic_template',
          path: `${folder}/render.json`,
          value: { id: renderId, type: input.type, title: input.title, sections: {} },
        },
      ]),
    (ws) => prepareEditorMetaSave(ws, workflowRef, meta, null),
  ]
}

export interface NewStepInput {
  bundle: string
  id: string
  /** Relative to the bundle. */
  path: string
  taskType: string
  /** Left out of the file when empty. */
  outputNamespace: string
  /** The plugin's catalogue entry; null for a task type with no descriptor. */
  entry: CatalogueEntry | null
  /** The `plugin_properties` to write; the entry's `x-prefill` properties when left out. */
  properties?: JsonValue
}

/** The create part for a step template: its properties (by default the `x-prefill` ones) and its manifest row. */
export function createStepSteps(input: NewStepInput): PrepareStep[] {
  const value = {
    id: input.id,
    task_type: input.taskType,
    ...(input.outputNamespace === '' ? {} : { output_namespace: input.outputNamespace }),
    plugin_properties: input.properties ?? (input.entry === null ? {} : prefillProperties(input.entry)),
  }
  return [
    (ws) =>
      prepareCreateArtifacts(ws, [
        { bundle: input.bundle, id: input.id, kind: 'subtask_template', path: input.path, value },
      ]),
  ]
}
