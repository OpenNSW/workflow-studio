// @vitest-environment node
// Acceptance tests for #7, unit layer: the save gate. #5's gateSave runs the active check, which #7 binds to
// tnswSaveCheck; only errors in the files a save writes refuse it, and a layout-only save checks nothing.
// Fixtures: test/fixtures/acceptance/workspace-npqs and workspace-npqs-apply (see SOURCES.md in each), edited in memory.
import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { prepareChain, type PreparedPart } from '@/domain/change'
import { prepareEditorMetaSave, type WorkflowEditorMeta } from '@/domain/editorMeta'
import { SaveCheckError, activeSaveCheck, gateSave } from '@/domain/saveCheck'
import { findArtifact, prepareArtifactSave, type Workspace } from '@/domain/workspace'
import { checkPreparedSave, tnswSaveCheck } from '@/domain/validation/saveGate'
import {
  APPLY_WF,
  NPQS_MANIFEST,
  NPQS_NOTIFY,
  NPQS_REVIEW_WF,
  NPQS_WF,
  loadVariant,
  refOf,
  rewrite,
  rewriteWorkflow,
  type Files,
  type Obj,
} from '@/test/acceptance/validationFixtures'

const NO_PINS = { pins: new Map<string, 'macro' | 'task'>() }
const MACRO = 'npqs_visual_sample_draw'
const REVIEW = 'npqs-visual-sample-draw--review-workflow'
const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'
const REVIEW_LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/review_workflow.layout'

const danglingE2 = (f: Files) => rewriteWorkflow(f, NPQS_WF, (w) => (w.edges[1].target_id = 'finish'))

function definition(ws: Workspace, bundle: string, id: string): WorkflowDefinition {
  const a = findArtifact(ws, { bundle, kind: 'workflow', id })
  if (a?.model?.kind !== 'workflow') throw new Error(`${id} is not a loaded workflow`)
  return a.model.value
}

function metaFor(def: WorkflowDefinition, level?: 'macro' | 'task'): WorkflowEditorMeta {
  return {
    ...(level === undefined ? {} : { level }),
    nodes: new Map(def.nodes.map((n, i) => [n.id, { x: 100 + 200 * i, y: 100 }])),
  }
}

/** Saves `id` with `change` applied to its definition, and its layout (with `level` pinned when given). */
async function workflowSave(
  ws: Workspace,
  bundle: string,
  id: string,
  change: (d: WorkflowDefinition) => WorkflowDefinition,
  level?: 'macro' | 'task',
): Promise<PreparedPart[]> {
  const ref = refOf(ws, bundle, 'workflow', id)
  const def = definition(ws, bundle, id)
  return prepareChain(ws, [
    (w) => prepareArtifactSave(w, ref, change(def)),
    (w) => prepareEditorMetaSave(w, ref, metaFor(def, level), null),
  ])
}

function refused(run: () => unknown): SaveCheckError {
  try {
    run()
  } catch (e) {
    expect(e).toBeInstanceOf(SaveCheckError)
    return e as SaveCheckError
  }
  throw new Error('expected gateSave to refuse the save')
}

const renamed = (d: WorkflowDefinition): WorkflowDefinition => ({ ...d, name: 'Edited' })

describe('Decision: #7 binds #5’s active save check', () => {
  it('Decision: activeSaveCheck is tnswSaveCheck', () => {
    expect(activeSaveCheck).toBe(tnswSaveCheck)
  })
})

describe('Decision: only errors in written files refuse a save', () => {
  it('Decision: renaming the AT-3 variant is refused with edge_missing_node at /edges/1/target_id', async () => {
    const ws = await loadVariant('workspace-npqs', danglingE2)
    const parts = await workflowSave(ws, 'npqs', MACRO, renamed)
    const gate = checkPreparedSave(parts)
    expect(gate.checked).toEqual([NPQS_WF])
    expect(gate.blocking.map((p) => [p.code, p.path, p.pointer])).toEqual([
      ['edge_missing_node', NPQS_WF, '/edges/1/target_id'],
    ])
    const err = refused(() => gateSave(parts, NO_PINS))
    expect(err.problems.map((p) => [p.severity, p.code, p.path, p.pointer])).toEqual([
      ['error', 'edge_missing_node', NPQS_WF, '/edges/1/target_id'],
    ])
  })

  it('Decision: a layout-only save of the same variant checks nothing and is never refused', async () => {
    const ws = await loadVariant('workspace-npqs', danglingE2)
    const parts = await workflowSave(ws, 'npqs', MACRO, (d) => d)
    expect(parts[0].writes).toHaveLength(0)
    expect(parts[1].writes.map((w) => w.path)).toEqual([LAYOUT])
    const gate = checkPreparedSave(parts)
    expect(gate.checked).toEqual([])
    expect(gate.blocking).toEqual([])
    expect(() => gateSave(parts, NO_PINS)).not.toThrow()
  })

  it('Decision: an error in a step template doesn’t refuse saving the workflow that uses it', async () => {
    const ws = await loadVariant('workspace-npqs', (f) =>
      rewrite(f, NPQS_NOTIFY, (v) => delete (v.plugin_properties as Obj).service_id),
    )
    const parts = await workflowSave(ws, 'npqs', REVIEW, renamed)
    const gate = checkPreparedSave(parts)
    expect(gate.checked).toEqual([NPQS_REVIEW_WF])
    expect(gate.problems.filter((p) => p.path === NPQS_NOTIFY)).toEqual([])
    expect(gate.blocking).toEqual([])
    expect(() => gateSave(parts, NO_PINS)).not.toThrow()
    expect(parts[1].writes.map((w) => w.path)).toEqual([REVIEW_LAYOUT])
  })

  it('Decision: a warning doesn’t refuse the save and is returned', async () => {
    const ws = await loadVariant('workspace-npqs-apply')
    const parts = await workflowSave(ws, 'tnsw', 'npqs-apply-phyto-cert', (d) => ({
      ...d,
      edges: [...d.edges, { id: 'e_extra', source_id: 'applicant_submission', target_id: 'end' }],
    }))
    const problems = gateSave(parts, NO_PINS)
    expect(problems.map((p) => [p.severity, p.code, p.path])).toEqual([['warning', 'extra_out_edges', APPLY_WF]])
  })

  it('Decision: a layout part’s pinned level is the level the save checks against', async () => {
    const unlink = (f: Files) =>
      rewrite(f, NPQS_MANIFEST, (m) => {
        m.artifacts = (m.artifacts as Obj[]).filter((r) => r.kind !== 'task_template')
      })
    const ws = await loadVariant('workspace-npqs', unlink)
    // Unpinned and unnamed: macro, so its TASK nodes naming step templates refuse the save.
    const unpinned = await workflowSave(ws, 'npqs', REVIEW, renamed)
    const err = refused(() => gateSave(unpinned, NO_PINS))
    expect(err.problems.map((p) => p.code)).toEqual(['task_template_wrong_kind', 'task_template_wrong_kind'])
    // The same save pinning `task` in its layout passes, with the pin's warning.
    const pinned = await workflowSave(ws, 'npqs', REVIEW, renamed, 'task')
    expect(checkPreparedSave(pinned).blocking).toEqual([])
    expect(gateSave(pinned, NO_PINS).map((p) => p.code)).toEqual(['level_pin_contradicts'])
    // A pin from the context is overridden by the layout part that removes it.
    const pins = new Map([[NPQS_REVIEW_WF, 'task' as const]])
    expect(checkPreparedSave(unpinned, { pins }).blocking.map((p) => p.code)).toEqual([
      'task_template_wrong_kind',
      'task_template_wrong_kind',
    ])
  })
})

describe('Decision: a check that throws refuses the save', () => {
  /** The parts, with the last part's workspace throwing on any read of its bundles. */
  function throwing(parts: PreparedPart[]): PreparedPart[] {
    const last = parts[parts.length - 1]
    const workspace = new Proxy(last.workspace, {
      get(target, prop, receiver) {
        if (prop === 'bundles') throw new Error('boom')
        return Reflect.get(target, prop, receiver) as unknown
      },
    })
    return [...parts.slice(0, -1), { ...last, workspace }]
  }

  it('Decision: a throw is one check_failed error on the first checked path', async () => {
    const ws = await loadVariant('workspace-npqs')
    const parts = throwing(await workflowSave(ws, 'npqs', MACRO, renamed))
    const problems = tnswSaveCheck(parts, NO_PINS)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({ severity: 'error', code: 'check_failed', path: NPQS_WF, pointer: '' })
    expect(problems[0].message).toMatch(/^Couldn.t check before saving: /)
    expect(problems[0].message).toContain('boom')
  })

  it('Decision: a throw with no checked path returns nothing', async () => {
    const ws = await loadVariant('workspace-npqs')
    const parts = throwing(await workflowSave(ws, 'npqs', MACRO, (d) => d))
    expect(parts[0].writes).toHaveLength(0)
    expect(tnswSaveCheck(parts, NO_PINS)).toEqual([])
  })
})
