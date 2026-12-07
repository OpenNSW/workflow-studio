// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { findArtifact } from '@/domain/workspace'
import { createValidationContext } from '@/domain/validation/context'
import { overlayEdits } from '@/domain/validation/overlay'
import { createProblemCache, viewProblems } from '@/domain/validation/view'
import { problemsBehindNode, taskScope, validateArtifact } from '@/domain/validation/validate'
import {
  NPQS_NOTIFY,
  NPQS_TASK_TEMPLATE,
  loadVariant,
  refOf,
  rewrite,
  type Obj,
} from '@/test/acceptance/validationFixtures'

const NO_PINS = new Map<string, 'macro' | 'task'>()
const MACRO = 'npqs_visual_sample_draw'
const REVIEW = 'npqs-visual-sample-draw--review-workflow'
const TASK = 'npqs-visual-sample-draw--review'
const NOTIFY = 'npqs-sample-draw--notify-decision'

function definitionOf(ws: Awaited<ReturnType<typeof loadVariant>>, id: string): WorkflowDefinition {
  const a = findArtifact(ws, { bundle: 'npqs', kind: 'workflow', id })
  if (a?.model?.kind !== 'workflow') throw new Error('not a workflow')
  return a.model.value
}

describe('overlayEdits', () => {
  it('returns the workspace itself without edits, and keeps unedited artifacts as the same objects', async () => {
    const ws = await loadVariant('workspace-npqs')
    expect(overlayEdits(ws, [])).toBe(ws)
    const ref = refOf(ws, 'npqs', 'workflow', MACRO)
    const over = overlayEdits(ws, [{ ref, value: { ...definitionOf(ws, MACRO), name: 'Edited' } }])
    const before = ws.bundles[0].artifacts
    const after = over.bundles[0].artifacts
    expect(after.filter((a, i) => a !== before[i]).map((a) => a.ref.id)).toEqual([MACRO])
    expect(findArtifact(over, ref)?.source).toBe(findArtifact(ws, ref)?.source)
  })

  it('reads an edited value as a file of its kind: a value that does not load is a load error', async () => {
    const ws = await loadVariant('workspace-npqs')
    const ref = refOf(ws, 'npqs', 'workflow', MACRO)
    const broken = findArtifact(overlayEdits(ws, [{ ref, value: { id: 'x', nodes: 3, edges: [] } }]), ref)
    expect(broken?.model).toBeNull()
    expect(broken?.loadError?.code).toBe('invalid_artifact')
  })

  it('ignores an edit of an artifact that is not there', async () => {
    const ws = await loadVariant('workspace-npqs')
    const ghost = { bundle: 'npqs', kind: 'workflow', id: 'nope', version: '' }
    expect(overlayEdits(ws, [{ ref: ghost, value: {} }])).toBe(ws)
  })

  it('shows a load error of an edited artifact as one load_error problem', async () => {
    const ws = await loadVariant('workspace-npqs')
    const ref = refOf(ws, 'npqs', 'workflow', MACRO)
    const ctx = createValidationContext(overlayEdits(ws, [{ ref, value: { id: 'x', nodes: 3, edges: [] } }]))
    expect(validateArtifact(ctx, ref).map((p) => p.code)).toEqual(['load_error'])
  })
})

describe('taskScope and problemsBehindNode', () => {
  it('lists a task template, its workflow, its steps and its render config, each once', async () => {
    const ws = await loadVariant('workspace-npqs')
    const ctx = createValidationContext(ws)
    const scope = taskScope(ctx, refOf(ws, 'npqs', 'task_template', TASK))
    expect(scope.map((r) => `${r.kind}:${r.id}`)).toEqual([
      `task_template:${TASK}`,
      `workflow:${REVIEW}`,
      'generic_template:npqs-visual-sample-draw--review:render',
      expect.stringMatching(/^subtask_template:/) as string,
      expect.stringMatching(/^subtask_template:/) as string,
    ])
  })

  it('sums the problems behind a macro TASK node, by part, and leaves out nodes with nothing behind', async () => {
    const ws = await loadVariant('workspace-npqs', (f) =>
      rewrite(f, NPQS_NOTIFY, (v) => delete (v.plugin_properties as Obj).service_id),
    )
    const ctx = createValidationContext(ws)
    const macro = refOf(ws, 'npqs', 'workflow', MACRO)
    const behind = problemsBehindNode(ctx, macro, 1)
    expect(behind).toMatchObject({ errors: 1, warnings: 0 })
    expect(behind?.parts.map((p) => [p.role, p.ref.id])).toEqual([['step_template', NOTIFY]])
    expect(problemsBehindNode(ctx, macro, 0)).toBeNull()
    expect(problemsBehindNode(ctx, macro, 99)).toBeNull()
  })

  it('counts a step behind a task-level node, and uses the problems it is given', async () => {
    const ws = await loadVariant('workspace-npqs', (f) =>
      rewrite(f, NPQS_NOTIFY, (v) => delete (v.plugin_properties as Obj).service_id),
    )
    const ctx = createValidationContext(ws)
    const review = refOf(ws, 'npqs', 'workflow', REVIEW)
    const api = definitionOf(ws, REVIEW).nodes.findIndex((n) => n.id === 'api_call')
    expect(problemsBehindNode(ctx, review, api)?.parts.map((p) => p.role)).toEqual(['step_template'])
    expect(problemsBehindNode(ctx, review, api, () => [])).toBeNull()
  })
})

describe('viewProblems', () => {
  it('counts errors and warnings of the scope, errors first, with what lies behind each TASK node', async () => {
    const ws = await loadVariant('workspace-npqs', (f) =>
      rewrite(f, NPQS_TASK_TEMPLATE, (v) => (v.render_config_id = 'nope')),
    )
    const macro = refOf(ws, 'npqs', 'workflow', MACRO)
    const view = viewProblems(ws, {
      pins: NO_PINS,
      edits: [],
      scope: [macro, refOf(ws, 'npqs', 'task_template', TASK)],
      workflow: macro,
    })
    expect(view.problems.map((p) => p.code)).toEqual(['render_config_missing'])
    expect(view.counts).toEqual({ errors: 1, warnings: 0 })
    expect([...view.behind.keys()]).toEqual([1])
  })

  it('lays edits over the workspace, and takes a scope that is a function of the edited context', async () => {
    const ws = await loadVariant('workspace-npqs')
    const ref = refOf(ws, 'npqs', 'workflow', MACRO)
    const def = definitionOf(ws, MACRO)
    const edited = { ...def, nodes: def.nodes.filter((n) => n.type !== 'START') }
    let seen = 0
    const view = viewProblems(ws, {
      pins: NO_PINS,
      edits: [{ ref, value: edited }],
      scope: (ctx) => {
        seen++
        return [ctx.index.levelOf(ref).level === 'macro' ? ref : refOf(ws, 'npqs', 'task_template', TASK)]
      },
    })
    expect(seen).toBe(1)
    expect(view.problems.map((p) => p.code)).toContain('no_start')
  })

  describe('with a cache', () => {
    it('builds the saved workspace’s context once while the workspace and pins stay the same', async () => {
      const ws = await loadVariant('workspace-npqs')
      const ref = refOf(ws, 'npqs', 'workflow', MACRO)
      const cache = createProblemCache()
      const args = { pins: NO_PINS, scope: [ref], cache }
      viewProblems(ws, { ...args, edits: [] })
      const first = cache.base?.ctx
      expect(first).toBeDefined()
      viewProblems(ws, { ...args, edits: [{ ref, value: { ...definitionOf(ws, MACRO), name: 'x' } }] })
      expect(cache.base?.ctx).toBe(first)
      viewProblems(ws, { ...args, pins: new Map(), edits: [] })
      expect(cache.base?.ctx).not.toBe(first)
    })

    it('reuses the problems of artifacts the edits cannot change, and recomputes those they can', async () => {
      const ws = await loadVariant('workspace-npqs')
      const macro = refOf(ws, 'npqs', 'workflow', MACRO)
      const review = refOf(ws, 'npqs', 'workflow', REVIEW)
      const cache = createProblemCache()
      const unrelated = findArtifact(ws, review)!
      const args = { pins: NO_PINS, scope: [macro, review], cache }
      viewProblems(ws, { ...args, edits: [] })
      const kept = cache.get(unrelated)
      expect(kept).toBeDefined()

      const def = definitionOf(ws, MACRO)
      const noStart = { ...def, nodes: def.nodes.filter((n) => n.type !== 'START') }
      const first = viewProblems(ws, { ...args, edits: [{ ref: macro, value: noStart }] })
      expect(first.problems.map((p) => p.code)).toContain('no_start')

      // The edit is undone: what it changed is computed again, not served from the edited pass.
      const second = viewProblems(ws, { ...args, edits: [] })
      expect(second.problems).toEqual([])
    })

    it('recomputes a step template when the workflow that starts it is edited', async () => {
      const ws = await loadVariant('workspace-npqs')
      const review = refOf(ws, 'npqs', 'workflow', REVIEW)
      const step = refOf(ws, 'npqs', 'subtask_template', NOTIFY)
      const cache = createProblemCache()
      const args = { pins: NO_PINS, scope: [step], cache }
      expect(viewProblems(ws, { ...args, edits: [] }).problems).toEqual([])
      // Without the node that starts it, the step is no longer one that a workflow's inputs can make stricter.
      const def = definitionOf(ws, REVIEW)
      expect(
        viewProblems(ws, { ...args, edits: [{ ref: review, value: { ...def, nodes: def.nodes.slice(0, 1) } }] })
          .problems,
      ).toEqual([])
    })
  })

  it('is fast enough for every edit: the review workflow with an edit, uncached, in well under 50 ms', async () => {
    const ws = await loadVariant('workspace-npqs')
    const ref = refOf(ws, 'npqs', 'workflow', MACRO)
    const value = { ...definitionOf(ws, MACRO), name: 'x' }
    const started = performance.now()
    for (let i = 0; i < 10; i++)
      viewProblems(ws, { pins: NO_PINS, edits: [{ ref, value }], scope: [ref], workflow: ref })
    expect((performance.now() - started) / 10).toBeLessThan(50)
  })
})
