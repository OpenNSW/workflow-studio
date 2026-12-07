import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import { findArtifact, type Workspace } from '@/domain/workspace'
import {
  createValidationContext,
  lookup,
  type ValidationContext,
  type ValidationOptions,
} from '@/domain/validation/context'
import { compareProblems, type Problem } from '@/domain/validation/problem'
import { renderConfigProblems } from '@/domain/validation/renderRules'
import { problemFor } from '@/domain/validation/rules'
import { stepTemplateProblems, taskTemplateProblems, NODE_INPUTS_SYMBOL } from '@/domain/validation/templateRules'
import { workflowProblems } from '@/domain/validation/workflowRules'

function problemsOf(ctx: ValidationContext, artifact: Artifact): Problem[] {
  if (artifact.loadError !== null) {
    return [problemFor(artifact, 'load_error', artifact.loadError.message, { pointer: '' })]
  }
  switch (artifact.model?.kind) {
    case 'workflow':
      return workflowProblems(ctx, artifact)
    case 'task_template':
      return taskTemplateProblems(ctx, artifact)
    case 'subtask_template':
      return stepTemplateProblems(ctx, artifact)
    case 'generic_template':
      return renderConfigProblems(ctx, artifact)
    default:
      return []
  }
}

/**
 * The problems of one artifact: errors first, then in document order. An artifact that isn't a workflow, task template,
 * step template or render config, or isn't in the workspace, has none.
 */
export function validateArtifact(ctx: ValidationContext, ref: ArtifactRef): Problem[] {
  const artifact = findArtifact(ctx.workspace, ref)
  return artifact === undefined ? [] : problemsOf(ctx, artifact).sort(compareProblems)
}

/** The problems of each of `refs`, in order, over one validation context. */
export function validateArtifacts(ws: Workspace, refs: readonly ArtifactRef[], options?: ValidationOptions): Problem[] {
  const ctx = createValidationContext(ws, options)
  return refs.flatMap((ref) => validateArtifact(ctx, ref))
}

export interface BehindPart {
  role: 'task_template' | 'task_workflow' | 'step_template' | 'render_config'
  ref: ArtifactRef
  errors: number
  warnings: number
}

/** What lies behind a TASK node: the problems of the artifacts it starts, summed. */
export interface BehindSummary {
  errors: number
  warnings: number
  parts: BehindPart[]
}

/**
 * The artifacts a task template stands for: itself, its task-level workflow, the step templates that workflow starts and
 * its render config, those that resolve, each once.
 */
export function taskScope(ctx: ValidationContext, taskTemplate: ArtifactRef): ArtifactRef[] {
  return scopeParts(ctx, taskTemplate).map((p) => p.ref)
}

type Part = Pick<BehindPart, 'role' | 'ref'>

function scopeParts(ctx: ValidationContext, taskTemplate: ArtifactRef): Part[] {
  const parts: Part[] = [{ role: 'task_template', ref: taskTemplate }]
  const seen = new Set<string>([JSON.stringify(taskTemplate)])
  const add = (role: Part['role'], ref: ArtifactRef | null): void => {
    if (ref === null || seen.has(JSON.stringify(ref))) return
    seen.add(JSON.stringify(ref))
    parts.push({ role, ref })
  }
  const links = ctx.index.outgoing(taskTemplate)
  const workflow = links.find((l) => l.pointer === '/workflow_id')?.target ?? null
  add('task_workflow', workflow)
  add('render_config', links.find((l) => l.pointer === '/render_config_id')?.target ?? null)
  if (workflow !== null) {
    for (const l of ctx.index.outgoing(workflow)) {
      if (l.nodeId !== undefined && l.target?.kind === 'subtask_template') add('step_template', l.target)
    }
  }
  return parts
}

function sum(parts: BehindPart[]): BehindSummary | null {
  const errors = parts.reduce((n, p) => n + p.errors, 0)
  const warnings = parts.reduce((n, p) => n + p.warnings, 0)
  return errors + warnings === 0 ? null : { errors, warnings, parts: parts.filter((p) => p.errors + p.warnings > 0) }
}

/**
 * The problems behind the TASK node at `nodeIndex` of `workflow`, or null when there are none or the node isn't a TASK
 * that names a template. A node that starts a task template stands for that task's scope; one that starts a step template,
 * for the step. A step's requirements that the nodes' inputs cause are left out: they are on the node itself.
 * `validate` gives an artifact's problems, so a caller can reuse what it has computed.
 */
export function problemsBehindNode(
  ctx: ValidationContext,
  workflow: ArtifactRef,
  nodeIndex: number,
  validate: (ref: ArtifactRef) => Problem[] = (ref) => validateArtifact(ctx, ref),
): BehindSummary | null {
  const owner = findArtifact(ctx.workspace, workflow)
  const node = owner?.model?.kind === 'workflow' ? owner.model.value.nodes[nodeIndex] : undefined
  if (owner === undefined || node === undefined || node.type !== 'TASK') return null
  const id = typeof node.task_template_id === 'string' ? node.task_template_id : ''
  const task = lookup(ctx, workflow.bundle, 'task_template', id)
  const step = task === undefined ? lookup(ctx, workflow.bundle, 'subtask_template', id) : undefined
  const parts: Part[] =
    task !== undefined
      ? scopeParts(ctx, task.ref)
      : step !== undefined
        ? [{ role: 'step_template', ref: step.ref }]
        : []
  return sum(
    parts.map(({ role, ref }) => {
      const own = validate(ref).filter((p) => p.source.symbol !== NODE_INPUTS_SYMBOL)
      return {
        role,
        ref,
        errors: own.filter((p) => p.severity === 'error').length,
        warnings: own.filter((p) => p.severity === 'warning').length,
      }
    }),
  )
}
