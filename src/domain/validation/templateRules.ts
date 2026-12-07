import type { Artifact, StepTemplate, TaskTemplate } from '@/domain/artifacts/types'
import { findEntry } from '@/domain/plugins/catalogue'
import { checkPluginProperties, inputsOfNode } from '@/domain/plugins/step'
import type { PropertyProblem } from '@/domain/plugins/schema'
import { lookup, type ValidationContext } from '@/domain/validation/context'
import type { Problem } from '@/domain/validation/problem'
import { descriptorProblem, problemFor, STEP_PARSE_SOURCE, type FixedCode, type Place } from '@/domain/validation/rules'
import { text } from '@/domain/validation/text'

/** The `source.symbol` of the problems a node's inputs cause in a step template, so a summary can tell them apart. */
export const NODE_INPUTS_SYMBOL = 'plugin properties (node inputs)'

/** Core's parse refusals that `Artifact.problems` holds, as problems. */
function parseRefusals(artifact: Artifact): Problem[] {
  return artifact.problems.map((p) =>
    problemFor(
      artifact,
      'core_parse_refusal',
      `${p.pointer} ${p.message}`,
      { pointer: p.pointer },
      artifact.model?.kind === 'subtask_template' ? STEP_PARSE_SOURCE : undefined,
    ),
  )
}

function emptyId(artifact: Artifact, id: string): Problem[] {
  return id === '' ? [problemFor(artifact, 'empty_id', 'The template has no id', { pointer: '/id' })] : []
}

/** What a reference to `id` of kind `what` finds: nothing wrong, or the message that says why it fails. */
function unresolved(
  ctx: ValidationContext,
  artifact: Artifact,
  kind: 'workflow' | 'generic_template',
  id: string,
  what: string,
): string | null {
  if (id === '') return `The task template names no ${what}`
  const found = lookup(ctx, artifact.ref.bundle, kind, id)
  if (found === undefined) return `The ${what} "${id}" isn't in bundle ${artifact.ref.bundle}`
  if (found.loadError !== null) return `The ${what} "${id}" can't be loaded: ${found.loadError.message}`
  return null
}

/** The rules for a loaded task template. */
export function taskTemplateProblems(ctx: ValidationContext, artifact: Artifact): Problem[] {
  if (artifact.model?.kind !== 'task_template') return []
  const value: TaskTemplate = artifact.model.value
  const out = [...emptyId(artifact, text(value.id)), ...parseRefusals(artifact)]
  const links: [FixedCode, 'workflow' | 'generic_template', string, string, string][] = [
    ['workflow_missing', 'workflow', text(value.workflow_id), 'workflow', '/workflow_id'],
    ['render_config_missing', 'generic_template', text(value.render_config_id), 'render config', '/render_config_id'],
  ]
  for (const [code, kind, id, what, pointer] of links) {
    const why = unresolved(ctx, artifact, kind, id, what)
    if (why !== null) out.push(problemFor(artifact, code, `${why}; starting this task fails`, { pointer }))
  }
  return out
}

function propertyProblem(
  artifact: Artifact,
  p: PropertyProblem,
  parks: boolean,
  source: string,
  place: Place,
  symbol = 'plugin properties',
): Problem {
  return descriptorProblem(artifact, 'plugin_property', p.message, place, {
    parks,
    certain: p.certain,
    source,
    symbol,
  })
}

/**
 * The conditional requirements the nodes that start `step` cause: one problem per pointer, a certain one in place of an
 * uncertain one. Only task-level workflows start steps, so other workflows' nodes are left out.
 */
function nodeConditional(
  ctx: ValidationContext,
  step: Artifact,
  value: StepTemplate,
  parks: boolean,
  source: string,
): Problem[] {
  const found = new Map<string, Problem>()
  for (const link of ctx.index.incoming(step.ref)) {
    const at = /^\/nodes\/(\d+)\/task_template_id$/.exec(link.pointer)
    if (at === null || link.from.kind !== 'workflow') continue
    const workflow = ctx.index.resolve(link.from.bundle, link.from.id, 'workflow')
    if (workflow?.model?.kind !== 'workflow' || ctx.index.levelOf(workflow.ref).level !== 'task') continue
    const node = workflow.model.value.nodes[Number(at[1])]
    if (node === undefined) continue
    for (const p of checkPluginProperties(value, ctx.catalogue, inputsOfNode(node))) {
      if (p.code !== 'missing_required_when') continue
      const problem = propertyProblem(step, p, parks, source, { pointer: p.pointer }, NODE_INPUTS_SYMBOL)
      const earlier = found.get(p.pointer)
      if (earlier === undefined || (earlier.severity === 'warning' && problem.severity === 'error')) {
        found.set(p.pointer, problem)
      }
    }
  }
  return [...found.values()]
}

/** The rules for a loaded step template. */
export function stepTemplateProblems(ctx: ValidationContext, artifact: Artifact): Problem[] {
  if (artifact.model?.kind !== 'subtask_template') return []
  const value: StepTemplate = artifact.model.value
  const out = [...emptyId(artifact, text(value.id)), ...parseRefusals(artifact)]
  const taskType = text(value.task_type)
  if (taskType === '') {
    out.push(
      problemFor(artifact, 'task_type_missing', 'The step template names no task_type, so starting it fails', {
        pointer: '/task_type',
      }),
    )
    return out
  }
  const entry = findEntry(ctx.catalogue, taskType)
  if (entry === undefined) {
    out.push(
      problemFor(
        artifact,
        'no_descriptor',
        `The task type "${taskType}" has no plugin descriptor, so its properties aren't checked; the host must register the plugin`,
        { pointer: '/task_type' },
      ),
    )
    return out
  }
  const { descriptor } = entry
  const parks = descriptor.propertiesInvalid === 'parks'
  for (const p of checkPluginProperties(value, ctx.catalogue)) {
    out.push(propertyProblem(artifact, p, parks, descriptor.source, { pointer: p.pointer }))
  }
  out.push(...nodeConditional(ctx, artifact, value, parks, descriptor.source))
  if (descriptor.outputNamespace === 'required' && text(value.output_namespace) === '') {
    out.push(
      descriptorProblem(
        artifact,
        'output_namespace_required',
        `The ${taskType} plugin needs an output_namespace`,
        { pointer: '/output_namespace' },
        { parks: true, source: descriptor.source, symbol: 'output namespace' },
      ),
    )
  }
  return out
}
