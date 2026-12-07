import type { Artifact } from '@/domain/artifacts/types'
import { findEntry } from '@/domain/plugins/catalogue'
import type { WorkflowLevel } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import type { NewNodeSpec } from '@/domain/workflowEdit/ops'

export type PaletteEntry =
  | { key: string; kind: 'node'; label: string; spec: NewNodeSpec }
  | {
      key: string
      kind: 'template'
      label: string
      templateKind: 'task_template' | 'subtask_template'
      spec: NewNodeSpec
    }

export interface PaletteGroup {
  key: string
  title: string
  entries: PaletteEntry[]
}

export interface TemplateChoice {
  id: string
  kind: 'task_template' | 'subtask_template'
}

function nodeEntry(label: string, spec: NewNodeSpec): PaletteEntry {
  return { key: `node:${label}`, kind: 'node', label, spec }
}

export const NODE_PALETTE: readonly PaletteEntry[] = [
  nodeEntry('START', { type: 'START' }),
  nodeEntry('END', { type: 'END' }),
  nodeEntry('TASK', { type: 'TASK' }),
  nodeEntry('GATEWAY EXCLUSIVE_SPLIT', { type: 'GATEWAY', gatewayType: 'EXCLUSIVE_SPLIT' }),
  nodeEntry('GATEWAY EXCLUSIVE_JOIN', { type: 'GATEWAY', gatewayType: 'EXCLUSIVE_JOIN' }),
]

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** The loaded templates of one kind in a bundle, sorted by id. */
function templatesOf(ws: Workspace, bundle: string, kind: TemplateChoice['kind']): Artifact[] {
  const found = ws.bundles.find((b) => b.name === bundle)
  return (found?.artifacts ?? [])
    .filter((a) => a.ref.kind === kind && a.model?.kind === kind)
    .sort((a, b) => compare(a.ref.id, b.ref.id))
}

function templateEntry(artifact: Artifact, templateKind: TemplateChoice['kind']): PaletteEntry {
  return {
    key: `template:${templateKind}:${artifact.ref.id}`,
    kind: 'template',
    label: artifact.ref.id,
    templateKind,
    spec: { type: 'TASK', taskTemplateId: artifact.ref.id },
  }
}

function taskTypeOf(step: Artifact): string | null {
  const type = step.model?.kind === 'subtask_template' ? step.model.value.task_type : null
  return typeof type === 'string' ? type : null
}

/** One group per plugin that a step template of the bundle uses, sorted by title, and a last group for the rest. */
function stepGroups(ws: Workspace, bundle: string): PaletteGroup[] {
  const byType = new Map<string, Artifact[]>()
  const opaque: Artifact[] = []
  for (const step of templatesOf(ws, bundle, 'subtask_template')) {
    const type = taskTypeOf(step)
    if (type === null || findEntry(ws.plugins, type) === undefined) opaque.push(step)
    else byType.set(type, [...(byType.get(type) ?? []), step])
  }
  const groups = [...byType].map(([type, steps]) => ({
    type,
    group: {
      key: `plugin:${type}`,
      title: findEntry(ws.plugins, type)?.descriptor.title ?? type,
      entries: steps.map((s) => templateEntry(s, 'subtask_template')),
    },
  }))
  groups.sort((a, b) => compare(a.group.title, b.group.title) || compare(a.type, b.type))
  const out = groups.map((g) => g.group)
  if (opaque.length > 0) {
    out.push({
      key: 'opaque',
      title: 'No descriptor',
      entries: opaque.map((s) => templateEntry(s, 'subtask_template')),
    })
  }
  return out
}

function taskGroup(ws: Workspace, bundle: string): PaletteGroup[] {
  const tasks = templatesOf(ws, bundle, 'task_template')
  if (tasks.length === 0) return []
  return [
    { key: 'task_templates', title: 'Task templates', entries: tasks.map((t) => templateEntry(t, 'task_template')) },
  ]
}

/**
 * The palette for a workflow of `level` in `bundle`: the node types, then the bundle's task templates in a macro
 * workflow, or its step templates grouped by plugin in a task-level one. A workflow whose level isn't known gets both.
 */
export function paletteFor(ws: Workspace, bundle: string, level: WorkflowLevel): PaletteGroup[] {
  const nodes: PaletteGroup = { key: 'nodes', title: 'Node types', entries: [...NODE_PALETTE] }
  if (level === 'macro') return [nodes, ...taskGroup(ws, bundle)]
  if (level === 'task') return [nodes, ...stepGroups(ws, bundle)]
  return [nodes, ...taskGroup(ws, bundle), ...stepGroups(ws, bundle)]
}

/** The templates a TASK node of this level can name, for the template field's suggestions. */
export function templateChoices(ws: Workspace, bundle: string, level: WorkflowLevel): TemplateChoice[] {
  const tasks = templatesOf(ws, bundle, 'task_template').map((a): TemplateChoice => ({
    id: a.ref.id,
    kind: 'task_template',
  }))
  const steps = templatesOf(ws, bundle, 'subtask_template').map((a): TemplateChoice => ({
    id: a.ref.id,
    kind: 'subtask_template',
  }))
  if (level === 'macro') return tasks
  if (level === 'task') return steps
  return [...tasks, ...steps]
}
