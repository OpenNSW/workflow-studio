import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact, WorkflowDefinition, WorkflowNode } from '@/domain/artifacts/types'
import { findEntry } from '@/domain/plugins/catalogue'
import { checkPluginProperties, inputsOfNode } from '@/domain/plugins/step'
import { lookup, type ValidationContext } from '@/domain/validation/context'
import { parseGoDuration } from '@/domain/validation/duration'
import { WORKFLOW_SHAPE, checkGoShape } from '@/domain/validation/goShape'
import type { Problem } from '@/domain/validation/problem'
import { checkGateways } from '@/domain/validation/regions'
import { edgePlace, nodePlace, problemFor, type Place, type RuleCode } from '@/domain/validation/rules'

const text = (v: unknown): string => (typeof v === 'string' ? v : '')

const NODE_TYPES = ['START', 'END', 'TASK', 'GATEWAY', 'SPLIT_TASK', 'TIMER', 'SIGNALING']
const GATEWAY_TYPES = [
  'EXCLUSIVE_SPLIT',
  'EXCLUSIVE_JOIN',
  'PARALLEL_SPLIT',
  'PARALLEL_JOIN',
  'BATCH_SPLIT',
  'BATCH_JOIN',
]
const SPLIT_GATEWAYS = ['EXCLUSIVE_SPLIT', 'PARALLEL_SPLIT', 'BATCH_SPLIT']
const SPLIT_MODES = ['SAME_TEMPLATE', 'DIFFERENT_TEMPLATES']
const FAILURE_MODES = ['FAIL_FAST', 'COLLECT_ALL']

/** The last pointer segment, unescaped, for a message. */
function lastSegment(pointer: string): string {
  return (pointer.slice(pointer.lastIndexOf('/') + 1) || 'the file').replace(/~1/g, '/').replace(/~0/g, '~')
}

/** What a repeated or empty id is called in a message. */
const quote = (id: string): string => `"${id}"`

class Collector {
  readonly problems: Problem[] = []
  private readonly artifact: Artifact
  constructor(artifact: Artifact) {
    this.artifact = artifact
  }
  add = (code: RuleCode, message: string, place: Place, override?: Parameters<typeof problemFor>[4]): void => {
    this.problems.push(problemFor(this.artifact, code, message, place, override))
  }
}

function checkIds(def: WorkflowDefinition, c: Collector): Set<string> {
  const nodeIds = new Map<string, number[]>()
  def.nodes.forEach((n, i) => {
    const id = text(n.id)
    nodeIds.set(id, [...(nodeIds.get(id) ?? []), i])
    if (id === '') c.add('empty_id', `Node ${i} has no id`, nodePlace(i, n, '/id'))
  })
  for (const [id, at] of nodeIds) {
    if (id === '' || at.length < 2) continue
    for (const i of at) {
      c.add(
        'duplicate_node_id',
        `Nodes ${at.join(', ')} all have the id ${quote(id)}; edges can't tell them apart`,
        nodePlace(i, def.nodes[i], '/id'),
      )
    }
  }
  const edgeIds = new Map<string, number[]>()
  def.edges.forEach((e, i) => {
    const id = text(e.id)
    edgeIds.set(id, [...(edgeIds.get(id) ?? []), i])
    if (id === '') c.add('empty_id', `Edge ${i} has no id`, edgePlace(i, e, '/id'))
  })
  for (const [id, at] of edgeIds) {
    if (id === '' || at.length < 2) continue
    for (const i of at) {
      c.add(
        'duplicate_edge_id',
        `Edges ${at.join(', ')} all have the id ${quote(id)}`,
        edgePlace(i, def.edges[i], '/id'),
      )
    }
  }
  return new Set([...nodeIds].filter(([, at]) => at.length > 1).map(([id]) => id))
}

function checkEndpoints(def: WorkflowDefinition, c: Collector): void {
  const ids = new Set(def.nodes.map((n) => text(n.id)))
  def.edges.forEach((e, i) => {
    const name = text(e.id) === '' ? `Edge ${i}` : `Edge ${quote(text(e.id))}`
    for (const [member, verb] of [
      ['source_id', 'starts at'],
      ['target_id', 'ends at'],
    ] as const) {
      const id = text(e[member])
      if (!ids.has(id)) {
        c.add(
          'edge_missing_node',
          `${name} ${verb} node ${quote(id)}, which doesn't exist`,
          edgePlace(i, e, `/${member}`),
        )
      }
    }
  })
}

function checkStart(def: WorkflowDefinition, outs: ReadonlyMap<string, number[]>, c: Collector): void {
  const starts = def.nodes.flatMap((n, i) => (n.type === 'START' ? [i] : []))
  if (starts.length === 0) {
    c.add('no_start', 'There is no START node, so the workflow fails to start', { pointer: '/nodes' })
    return
  }
  const first = def.nodes[starts[0]]
  for (const i of starts.slice(1)) {
    c.add(
      'extra_start',
      `There is more than one START node: TNSW starts from the first one, ${quote(text(first.id))}, and never uses ${quote(text(def.nodes[i].id))}`,
      nodePlace(i, def.nodes[i], '/type'),
    )
  }
  if ((outs.get(text(first.id)) ?? []).length === 0) {
    c.add(
      'start_no_out_edge',
      `START node ${quote(text(first.id))} has no outgoing edge, so the workflow parks as soon as it starts`,
      nodePlace(starts[0], first),
    )
  }
}

function checkOutEdges(
  def: WorkflowDefinition,
  i: number,
  node: WorkflowNode,
  outs: ReadonlyMap<string, number[]>,
  c: Collector,
): void {
  const out = outs.get(text(node.id)) ?? []
  const at = nodePlace(i, node)
  const name = `${text(node.type) === 'GATEWAY' ? text(node.gateway_type) : text(node.type)} node ${quote(text(node.id))}`
  const firstEdge = (): string => quote(text(def.edges[out[0]].id) || `#${out[0]}`)
  const extra = (): void =>
    c.add(
      'extra_out_edges',
      `${name} has ${out.length} outgoing edges; only the first, ${firstEdge()}, is followed`,
      at,
    )
  const exactlyOne = (): void => {
    if (out.length !== 1) {
      c.add('out_edge_count', `${name} must have exactly 1 outgoing edge, got ${out.length}`, at)
    }
  }
  switch (node.type) {
    case 'START':
    case 'TASK':
    case 'SPLIT_TASK':
      if (out.length > 1) extra()
      break
    case 'END':
      if (out.length > 0) c.add('end_out_edges', `${name} has outgoing edges; TNSW ignores them`, at)
      break
    case 'TIMER':
    case 'SIGNALING':
      exactlyOne()
      break
    case 'GATEWAY':
      switch (node.gateway_type) {
        case 'EXCLUSIVE_SPLIT':
        case 'PARALLEL_SPLIT':
        case 'BATCH_SPLIT':
          if (out.length === 0) c.add('split_no_out_edges', `${name} has no outgoing edges`, at)
          break
        case 'EXCLUSIVE_JOIN':
        case 'BATCH_JOIN':
          exactlyOne()
          break
        case 'PARALLEL_JOIN':
          if (out.length > 1) {
            c.add('out_edge_count', `${name} cannot have more than 1 outgoing edge, got ${out.length}`, at)
          }
          break
      }
      break
  }
}

function checkConfig(ctx: ValidationContext, artifact: Artifact, i: number, node: WorkflowNode, c: Collector): void {
  const name = `${text(node.type)} node ${quote(text(node.id))}`
  switch (node.type) {
    case 'TIMER': {
      const timer = isJsonObject(node.timer) ? node.timer : null
      const place = nodePlace(i, node, timer === null ? '/timer' : '/timer/duration')
      const duration = text(timer?.duration)
      if (duration === '') {
        c.add('timer_duration', `${name}: timer.duration is required`, place)
        break
      }
      const ns = parseGoDuration(duration)
      if (ns === null) {
        c.add(
          'timer_duration',
          `${name}: timer.duration ${quote(duration)} isn't a duration like "30s" or "1h30m"`,
          place,
        )
      } else if (ns <= 0) {
        c.add('timer_duration', `${name}: timer.duration must be positive, got ${quote(duration)}`, place)
      }
      break
    }
    case 'SIGNALING': {
      const cfg = isJsonObject(node.signaling) ? node.signaling : null
      if (cfg === null) {
        c.add('signaling_config', `${name}: the signaling config is required`, nodePlace(i, node, '/signaling'))
        break
      }
      if (text(cfg.signal_name) === '') {
        c.add('signaling_config', `${name}: signal_name is required`, nodePlace(i, node, '/signaling/signal_name'))
      }
      if (cfg.type !== 'EMIT' && cfg.type !== 'WAIT') {
        c.add(
          'signaling_config',
          `${name}: signaling.type ${quote(text(cfg.type))} must be EMIT or WAIT`,
          nodePlace(i, node, '/signaling/type'),
        )
      }
      break
    }
    case 'SPLIT_TASK':
      checkSplitTask(ctx, artifact, i, node, name, c)
      break
    case 'GATEWAY':
      if (!GATEWAY_TYPES.includes(text(node.gateway_type))) {
        c.add(
          'unknown_gateway_type',
          `${name} has gateway_type ${quote(text(node.gateway_type))}, which TNSW doesn't know; it parks with a definition error when reached`,
          nodePlace(i, node, '/gateway_type'),
        )
      }
      break
  }
}

function checkSplitTask(
  ctx: ValidationContext,
  artifact: Artifact,
  i: number,
  node: WorkflowNode,
  name: string,
  c: Collector,
): void {
  const cfg = isJsonObject(node.split_task) ? node.split_task : null
  if (cfg === null) {
    c.add('split_task_config', `${name}: the split_task config is required`, nodePlace(i, node, '/split_task'))
    return
  }
  if (text(cfg.items_variable) === '') {
    c.add(
      'split_task_config',
      `${name}: split_task.items_variable is required`,
      nodePlace(i, node, '/split_task/items_variable'),
    )
  }
  const mode = text(cfg.mode)
  if (!SPLIT_MODES.includes(mode)) {
    c.add(
      'split_mode_unknown',
      `${name}: split_task.mode ${quote(mode)} is neither SAME_TEMPLATE nor DIFFERENT_TEMPLATES; TNSW runs it as SAME_TEMPLATE`,
      nodePlace(i, node, '/split_task/mode'),
    )
  }
  const failure = text(cfg.failure_mode)
  if (!FAILURE_MODES.includes(failure)) {
    c.add(
      'split_failure_mode',
      `${name}: split_task.failure_mode ${quote(failure)} is neither FAIL_FAST nor COLLECT_ALL; failed branches are not handled either way`,
      nodePlace(i, node, '/split_task/failure_mode'),
    )
  }
  if (mode !== 'DIFFERENT_TEMPLATES') {
    const id = text(node.task_template_id)
    if (lookup(ctx, artifact.ref.bundle, 'workflow', id)?.model?.kind !== 'workflow') {
      c.add(
        'split_workflow_missing',
        id === ''
          ? `${name} names no workflow in task_template_id to run for each item`
          : `${name} runs workflow ${quote(id)} for each item, which isn't in bundle ${artifact.ref.bundle}`,
        nodePlace(i, node, '/task_template_id'),
      )
    }
  }
}

function checkConditions(def: WorkflowDefinition, c: Collector): void {
  const firstNode = new Map<string, WorkflowNode>()
  for (const n of def.nodes) if (!firstNode.has(text(n.id))) firstNode.set(text(n.id), n)
  def.edges.forEach((e, i) => {
    if (text(e.condition) === '') return
    const source = firstNode.get(text(e.source_id))
    if (source === undefined) return
    if (source.type === 'GATEWAY' && SPLIT_GATEWAYS.includes(text(source.gateway_type))) return
    c.add(
      'ignored_condition',
      `Edge ${quote(text(e.id))} has a condition, but ${quote(text(source.id))} isn't a split gateway, so TNSW ignores it`,
      edgePlace(i, e, '/condition'),
    )
  })
}

function checkLevel(ctx: ValidationContext, artifact: Artifact, def: WorkflowDefinition, c: Collector): void {
  const info = ctx.index.levelOf(artifact.ref)
  const named = ctx.index.taskTemplatesOf(artifact.ref)
  if (info.pinned && info.level === 'macro' && named.length > 0) {
    c.add(
      'level_pin_contradicts',
      `The level is pinned as macro, but task template ${quote(named[0].id)} runs this workflow as its workflow_id, so TNSW runs it at task level`,
      { pointer: '' },
    )
  } else if (info.pinned && info.level === 'task' && named.length === 0) {
    c.add(
      'level_pin_contradicts',
      'The level is pinned as task level, but no task template names this workflow as its workflow_id; link it from a task template so TNSW runs it at task level',
      { pointer: '' },
    )
  }
  def.nodes.forEach((node, i) => {
    const name = `${text(node.type)} node ${quote(text(node.id))}`
    if (node.type === 'TASK') checkTaskNode(ctx, artifact, info.level, i, node, c)
    if (info.level !== 'task') return
    if (node.type === 'GATEWAY' && node.gateway_type === 'PARALLEL_SPLIT') {
      c.add(
        'task_level_parallel',
        `${name} is a PARALLEL_SPLIT in a task-level workflow, which TNSW refuses to start`,
        nodePlace(i, node, '/gateway_type'),
      )
    } else if (
      (node.type === 'GATEWAY' && node.gateway_type === 'BATCH_SPLIT') ||
      node.type === 'SPLIT_TASK' ||
      node.type === 'SIGNALING'
    ) {
      c.add(
        'task_level_child_workflow',
        `${node.type === 'GATEWAY' ? 'BATCH_SPLIT' : text(node.type)} node ${quote(text(node.id))} starts child workflows or signals, which a task-level workflow is not meant to`,
        nodePlace(i, node, node.type === 'GATEWAY' ? '/gateway_type' : '/type'),
      )
    }
  })
}

function checkTaskNode(
  ctx: ValidationContext,
  artifact: Artifact,
  level: string,
  i: number,
  node: WorkflowNode,
  c: Collector,
): void {
  const id = text(node.task_template_id)
  const place = nodePlace(i, node, '/task_template_id')
  const name = `TASK node ${quote(text(node.id))}`
  const bundle = artifact.ref.bundle
  const task = lookup(ctx, bundle, 'task_template', id)
  const step = lookup(ctx, bundle, 'subtask_template', id)
  if (task === undefined && step === undefined) {
    c.add(
      'task_template_missing',
      id === ''
        ? `${name} names no task template`
        : `${name} starts ${quote(id)}, which is neither a task template nor a step template in bundle ${bundle}`,
      place,
    )
  } else if (level === 'macro' && task === undefined) {
    c.add(
      'task_template_wrong_kind',
      `${name} starts ${quote(id)}, a step template, but a macro workflow starts task templates. If this is a task-level workflow, pin it as task level or link it from a task template`,
      place,
    )
  } else if (level === 'task' && step === undefined) {
    c.add(
      'task_template_wrong_kind',
      `${name} starts ${quote(id)}, a task template, but a task-level workflow starts step templates`,
      place,
    )
  }
}

/** A task-level TASK node's inputs against its step's conditional properties. */
function checkNodeInputs(ctx: ValidationContext, artifact: Artifact, def: WorkflowDefinition, c: Collector): void {
  if (ctx.index.levelOf(artifact.ref).level !== 'task') return
  def.nodes.forEach((node, i) => {
    if (node.type !== 'TASK') return
    const step = lookup(ctx, artifact.ref.bundle, 'subtask_template', text(node.task_template_id))
    if (step?.model?.kind !== 'subtask_template') return
    const entry =
      typeof step.model.value.task_type === 'string' ? findEntry(ctx.catalogue, step.model.value.task_type) : undefined
    if (entry === undefined) return
    const parks = entry.descriptor.propertiesInvalid === 'parks'
    for (const p of checkPluginProperties(step.model.value, ctx.catalogue, inputsOfNode(node))) {
      if (p.code !== 'missing_required_when') continue
      c.add(
        'plugin_property_for_node',
        `TASK node ${quote(text(node.id))} starts step template ${quote(step.ref.id)}, where ${p.message}`,
        nodePlace(i, node, '/input_mapping'),
        {
          severity: parks && p.certain !== false ? 'error' : 'warning',
          source: { repo: 'core', file: entry.descriptor.source, symbol: 'plugin properties' },
        },
      )
    }
  })
}

/** Every rule for one loaded workflow. */
export function workflowProblems(ctx: ValidationContext, artifact: Artifact): Problem[] {
  if (artifact.model?.kind !== 'workflow') return []
  const def = artifact.model.value
  const c = new Collector(artifact)

  for (const m of checkGoShape(def, WORKFLOW_SHAPE, '')) {
    c.add('wrong_json_type', `${lastSegment(m.pointer)} must be ${m.expected}`, { pointer: m.pointer })
  }
  const repeated = checkIds(def, c)
  checkEndpoints(def, c)
  const outs = new Map<string, number[]>()
  def.edges.forEach((e, i) => outs.set(text(e.source_id), [...(outs.get(text(e.source_id)) ?? []), i]))
  checkStart(def, outs, c)
  def.nodes.forEach((node, i) => {
    if (!NODE_TYPES.includes(text(node.type))) {
      c.add(
        'unknown_node_type',
        `Node ${quote(text(node.id))} has type ${quote(text(node.type))}, which TNSW doesn't know; it parks with a definition error when reached`,
        nodePlace(i, node, '/type'),
      )
      return
    }
    if (!repeated.has(text(node.id))) checkOutEdges(def, i, node, outs, c)
    checkConfig(ctx, artifact, i, node, c)
  })
  checkGateways(def, c.add)
  checkConditions(def, c)
  checkLevel(ctx, artifact, def, c)
  checkNodeInputs(ctx, artifact, def, c)
  return c.problems
}
