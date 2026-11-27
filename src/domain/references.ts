import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact, ArtifactKind, ArtifactRef } from '@/domain/artifacts/types'
import { escapePointer } from '@/domain/json/pointer'
import { pluginReferenceSource } from '@/domain/plugins/step'
import type { Workspace } from '@/domain/workspace'

export type WorkflowLevel = 'macro' | 'task' | 'unknown' | 'conflict'

export interface Reference {
  from: ArtifactRef
  /** JSON pointer to the field holding the link, in the source artifact. */
  pointer: string
  nodeId?: string
  targetId: string
  targetKinds: ArtifactKind[]
  /** The bundle searched: the source's own unless the raw reference named one; null when it is unknown. */
  targetBundle: string | null
  /** Every pointer holding this link, in document order; `pointer` is the first. */
  pointers: string[]
  /** Null when no artifact in the searched bundle matches (a dangling reference). */
  target: ArtifactRef | null
}

export interface LevelInfo {
  level: WorkflowLevel
  pinned: boolean
  reasons: string[]
}

export interface ReferenceIndex {
  resolve(bundle: string, id: string, kind: ArtifactKind): Artifact | undefined
  outgoing(ref: ArtifactRef): Reference[]
  incoming(ref: ArtifactRef): Reference[]
  levelOf(ref: ArtifactRef): LevelInfo
  readonly dangling: Reference[]
}

const refKey = (r: ArtifactRef): string => JSON.stringify([r.bundle, r.kind, r.id, r.version])
const typeKey = (bundle: string, kind: string, id: string): string => JSON.stringify([bundle, kind, id])

/** A link a source found in an artifact, before it is resolved. */
export interface RawReference {
  pointer: string
  nodeId?: string
  targetId: string
  targetKinds: ArtifactKind[]
  /** The bundle to search: undefined is the source's own bundle, null is unknown (always dangling). */
  targetBundle?: string | null
  /** Every pointer holding this link, in document order; defaults to `[pointer]`. */
  pointers?: string[]
}

export type ReferenceSource = (artifact: Artifact) => RawReference[]

export interface ReferenceIndexOptions {
  /** Where links come from besides the built-in artifact fields; `[pluginReferenceSource(ws.plugins)]` by default. */
  sources?: ReferenceSource[]
}

function workflowReferences(artifact: Artifact): RawReference[] {
  if (artifact.model?.kind !== 'workflow') return []
  const out: RawReference[] = []
  artifact.model.value.nodes.forEach((node, i) => {
    const templateId = node.task_template_id
    if (typeof templateId !== 'string') return
    const pointer = `/nodes/${i}/task_template_id`
    if (node.type === 'TASK') {
      out.push({
        pointer,
        nodeId: node.id,
        targetId: templateId,
        targetKinds: ['task_template', 'subtask_template'],
      })
    } else if (
      node.type === 'SPLIT_TASK' &&
      isJsonObject(node.split_task) &&
      node.split_task.mode === 'SAME_TEMPLATE'
    ) {
      out.push({ pointer, nodeId: node.id, targetId: templateId, targetKinds: ['workflow'] })
    }
  })
  return out
}

function taskTemplateReferences(artifact: Artifact): RawReference[] {
  if (artifact.model?.kind !== 'task_template') return []
  const value = artifact.model.value
  const out: RawReference[] = []
  if (typeof value.workflow_id === 'string') {
    out.push({ pointer: '/workflow_id', targetId: value.workflow_id, targetKinds: ['workflow'] })
  }
  if (typeof value.render_config_id === 'string') {
    out.push({ pointer: '/render_config_id', targetId: value.render_config_id, targetKinds: ['generic_template'] })
  }
  return out
}

function renderConfigReferences(artifact: Artifact): RawReference[] {
  const model = artifact.model
  if (model?.kind !== 'generic_template' || model.shape !== 'render_config' || !isJsonObject(model.value)) return []
  const sections = model.value.sections
  if (!isJsonObject(sections)) return []
  const out: RawReference[] = []
  for (const [key, section] of Object.entries(sections)) {
    if (isJsonObject(section) && typeof section.templateId === 'string') {
      out.push({
        pointer: `/sections/${escapePointer(key)}/templateId`,
        targetId: section.templateId,
        targetKinds: ['generic_template'],
      })
    }
  }
  return out
}

/**
 * Indexes the links between a workspace's artifacts. Links resolve within one bundle, by id and kind, preferring the
 * unversioned row. A link to nothing is reported in `dangling`, never thrown.
 */
export function buildReferenceIndex(
  ws: Workspace,
  pins: Map<string, 'macro' | 'task'> = new Map(),
  options: ReferenceIndexOptions = {},
): ReferenceIndex {
  const sources = options.sources ?? [pluginReferenceSource(ws.plugins)]
  const byType = new Map<string, Artifact[]>()
  const all: Artifact[] = []
  for (const bundle of ws.bundles) {
    for (const artifact of bundle.artifacts) {
      if (artifact.loadError || !artifact.model) continue
      all.push(artifact)
      const key = typeKey(artifact.ref.bundle, artifact.ref.kind, artifact.ref.id)
      byType.set(key, [...(byType.get(key) ?? []), artifact])
    }
  }

  const resolve = (bundle: string, id: string, kind: ArtifactKind): Artifact | undefined => {
    const candidates = byType.get(typeKey(bundle, kind, id)) ?? []
    return candidates.find((a) => a.ref.version === '') ?? candidates[0]
  }

  const outgoing = new Map<string, Reference[]>()
  const incoming = new Map<string, Reference[]>()
  const dangling: Reference[] = []
  const push = (map: Map<string, Reference[]>, key: string, ref: Reference): void => {
    map.set(key, [...(map.get(key) ?? []), ref])
  }

  for (const artifact of all) {
    const raws = [
      ...workflowReferences(artifact),
      ...taskTemplateReferences(artifact),
      ...renderConfigReferences(artifact),
      ...sources.flatMap((source) => source(artifact)),
    ]
    for (const { targetBundle: named, pointers, ...raw } of raws) {
      const targetBundle = named === undefined ? artifact.ref.bundle : named
      let target: ArtifactRef | null = null
      if (targetBundle !== null) {
        for (const kind of raw.targetKinds) {
          const found = resolve(targetBundle, raw.targetId, kind)
          if (found) {
            target = found.ref
            break
          }
        }
      }
      const reference: Reference = {
        from: artifact.ref,
        ...raw,
        targetBundle,
        pointers: pointers ?? [raw.pointer],
        target,
      }
      push(outgoing, refKey(artifact.ref), reference)
      if (target) push(incoming, refKey(target), reference)
      else dangling.push(reference)
    }
  }

  const levelOf = (ref: ArtifactRef): LevelInfo => {
    const artifact = all.find((a) => refKey(a.ref) === refKey(ref))
    if (artifact?.model?.kind !== 'workflow') return { level: 'unknown', pinned: false, reasons: [] }
    const pin = pins.get(artifact.path)
    if (pin) return { level: pin, pinned: true, reasons: ['the level is pinned'] }

    const reasons: string[] = []
    const levels = new Set<'macro' | 'task'>()
    const used = (incoming.get(refKey(ref)) ?? []).filter((r) => r.pointer === '/workflow_id')
    if (used.length > 0) {
      levels.add('task')
      reasons.push(`task template "${used[0].from.id}" runs it as its workflow_id`)
    }
    const kinds = new Set<string>()
    for (const r of outgoing.get(refKey(ref)) ?? []) {
      if (r.nodeId !== undefined && r.targetKinds.includes('task_template') && r.target) kinds.add(r.target.kind)
    }
    if (kinds.size === 1 && kinds.has('task_template')) {
      levels.add('macro')
      reasons.push('its TASK nodes start task templates')
    } else if (kinds.size === 1 && kinds.has('subtask_template')) {
      levels.add('task')
      reasons.push('its TASK nodes start subtask templates')
    }
    if (levels.size === 2) return { level: 'conflict', pinned: false, reasons }
    const [only] = levels
    return { level: only ?? 'unknown', pinned: false, reasons }
  }

  return {
    resolve,
    outgoing: (ref) => outgoing.get(refKey(ref)) ?? [],
    incoming: (ref) => incoming.get(refKey(ref)) ?? [],
    levelOf,
    dangling,
  }
}
