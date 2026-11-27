// Helpers for #7's validation acceptance tests. Workspaces are the real domain's openWorkspace over a memory store
// holding a fixture from test/fixtures/acceptance/ (see each SOURCES.md), with a broken variant made in memory per case.
import { expect } from 'vitest'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { findArtifact, type Workspace } from '@/domain/workspace'
import type { Problem } from '@/domain/validation/problem'
import { loadFixture } from './canvasApp'

export type Files = Record<string, string>
export type Obj = Record<string, unknown>

// workspace-npqs (bundle `npqs`)
export const NPQS_WF = 'npqs/npqs_visual_sample_draw/workflow.json'
export const NPQS_REVIEW_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'
export const NPQS_TASK_TEMPLATE = 'npqs/npqs_visual_sample_draw/task_template.json'
export const NPQS_NOTIFY = 'npqs/npqs_sample_draw/notify_decision.json'
export const NPQS_RENDER = 'npqs/npqs_visual_sample_draw/render.json'
export const NPQS_MANIFEST = 'npqs/manifest.json'
// workspace-npqs-apply (bundle `tnsw`)
export const APPLY_WF = 'tnsw/npqs/1-apply/workflow.json'
export const APPLY_REVIEWER_STEP = 'tnsw/npqs/1-apply/reviewerinput.json'
// workspace-tnsw-macros (bundle `tnsw`)
export const SLTB_WF = 'tnsw/sltb/sltb_workflow.json'
export const NPQS_MACRO_WF = 'tnsw/npqs/npqs_workflow.json'
export const TRADE_WF = 'tnsw/trade/trade_workflow.json'

/** Rewrites the JSON file at `path` through `f`, written back as `JSON.stringify(v, null, 2)` plus a newline. */
export function rewrite(files: Files, path: string, f: (v: Obj) => void): void {
  expect(files[path], `fixture file ${path}`).toBeDefined()
  const v = JSON.parse(files[path]) as Obj
  f(v)
  files[path] = JSON.stringify(v, null, 2) + '\n'
}

export interface WfNode {
  id: string
  type: string
  [k: string]: unknown
}
export interface WfEdge {
  id: string
  source_id: string
  target_id: string
  [k: string]: unknown
}

/** Rewrites a workflow file's nodes and edges through `f`. */
export function rewriteWorkflow(
  files: Files,
  path: string,
  f: (w: { nodes: WfNode[]; edges: WfEdge[] }) => void,
): void {
  rewrite(files, path, (v) => f(v as unknown as { nodes: WfNode[]; edges: WfEdge[] }))
}

/** Loads `fixture` with `edit` applied; every file the case touches must still load (the variant is valid JSON). */
export async function loadVariant(fixture: string, edit?: (files: Files) => void): Promise<Workspace> {
  const { workspace } = await loadFixture(fixture, edit)
  for (const b of workspace.bundles) {
    expect(b.manifestError, `manifest of ${b.name}`).toBeNull()
    for (const a of b.artifacts) expect(a.loadError, `load error of ${a.path}`).toBeNull()
  }
  return workspace
}

/** The full ref (with version) of the loaded artifact `bundle/kind/id`. */
export function refOf(ws: Workspace, bundle: string, kind: string, id: string): ArtifactRef {
  const a = findArtifact(ws, { bundle, kind, id })
  expect(a, `${kind} ${bundle}/${id}`).toBeDefined()
  return a!.ref
}

/** Every loaded workflow, task template, step template and render config in the workspace. */
export function checkedRefs(ws: Workspace): ArtifactRef[] {
  return ws.bundles.flatMap((b) =>
    b.artifacts
      .filter((a) => {
        const m = a.model
        if (a.loadError !== null || m === null) return false
        if (m.kind === 'workflow' || m.kind === 'task_template' || m.kind === 'subtask_template') return true
        return m.kind === 'generic_template' && m.shape === 'render_config'
      })
      .map((a) => a.ref),
  )
}

export const errorsOf = (ps: readonly Problem[]): Problem[] => ps.filter((p) => p.severity === 'error')
export const warningsOf = (ps: readonly Problem[]): Problem[] => ps.filter((p) => p.severity === 'warning')

/** A problem's identity without its message and source, for comparing lists. */
export function brief(p: Problem): {
  severity: string
  code: string
  id: string
  pointer: string
  nodeId?: string
  edgeId?: string
} {
  return {
    severity: p.severity,
    code: p.code,
    id: p.artifact.id,
    pointer: p.pointer,
    ...(p.nodeId === undefined ? {} : { nodeId: p.nodeId }),
    ...(p.edgeId === undefined ? {} : { edgeId: p.edgeId }),
  }
}

const key = (p: Problem): string => JSON.stringify(brief(p))

/** The problems in `after` that `before` doesn't have (compared by `brief`). */
export function added(before: readonly Problem[], after: readonly Problem[]): Problem[] {
  const seen = new Set(before.map(key))
  return after.filter((p) => !seen.has(key(p)))
}

/** A readable list for assertion messages. */
export function show(ps: readonly Problem[]): string {
  return ps.map((p) => `${p.severity} ${p.code} ${p.artifact.id}${p.pointer} ${p.message}`).join('\n')
}
