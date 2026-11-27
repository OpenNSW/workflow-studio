// @vitest-environment node
// Acceptance tests for #7's Decision "one level rule, the host's": #1's levelOf runs a workflow at task level only when
// a task template's workflow_id names it, else macro, unless pinned. Fixtures: test/fixtures/acceptance/workspace-npqs,
// workspace-npqs-apply, workspace-tnsw-macros, workspace-tnsw-npqs and workspace-trade-split (see SOURCES.md in each),
// edited in memory per case.
import { describe, expect, it } from 'vitest'
import { buildReferenceIndex } from '@/domain/references'
import {
  NPQS_MANIFEST,
  NPQS_REVIEW_WF,
  NPQS_WF,
  loadVariant,
  refOf,
  rewrite,
  rewriteWorkflow,
  type Files,
  type Obj,
} from '@/test/acceptance/validationFixtures'

const MACRO = 'npqs_visual_sample_draw'
const REVIEW = 'npqs-visual-sample-draw--review-workflow'
const TASK_TEMPLATE = 'npqs-visual-sample-draw--review'
const NO_TASK_TEMPLATE = 'no task template runs it as its workflow_id'

const unlinkReview = (f: Files) =>
  rewrite(f, NPQS_MANIFEST, (m) => {
    m.artifacts = (m.artifacts as Obj[]).filter((r) => !(r.kind === 'task_template' && r.id === TASK_TEMPLATE))
  })

describe('Decision: levelOf adopts the host rule', () => {
  it('Decision: a workflow a task template names is task; a macro whose TASK nodes start task templates keeps its reason', async () => {
    const ws = await loadVariant('workspace-npqs')
    const index = buildReferenceIndex(ws)
    expect(index.levelOf(refOf(ws, 'npqs', 'workflow', REVIEW))).toEqual({
      level: 'task',
      pinned: false,
      reasons: [`task template "${TASK_TEMPLATE}" runs it as its workflow_id`],
    })
    expect(index.levelOf(refOf(ws, 'npqs', 'workflow', MACRO))).toEqual({
      level: 'macro',
      pinned: false,
      reasons: ['its TASK nodes start task templates'],
    })
  })

  it('Decision: a step workflow no task template names is macro, not task, with the "no task template" reason', async () => {
    const ws = await loadVariant('workspace-npqs', unlinkReview)
    expect(buildReferenceIndex(ws).levelOf(refOf(ws, 'npqs', 'workflow', REVIEW))).toEqual({
      level: 'macro',
      pinned: false,
      reasons: [NO_TASK_TEMPLATE],
    })
  })

  it('Decision: a workflow with no evidence at all is macro, not unknown', async () => {
    const ws = await loadVariant('workspace-npqs', (f) => {
      rewriteWorkflow(f, NPQS_WF, (w) => {
        w.nodes = []
        w.edges = []
      })
    })
    expect(buildReferenceIndex(ws).levelOf(refOf(ws, 'npqs', 'workflow', MACRO))).toEqual({
      level: 'macro',
      pinned: false,
      reasons: [NO_TASK_TEMPLATE],
    })
  })

  it('Decision: evidence that used to contradict is task, never conflict, with one reason', async () => {
    // The review workflow is named by a task template and one of its TASK nodes starts that task template.
    const ws = await loadVariant('workspace-npqs', (f) =>
      rewriteWorkflow(f, NPQS_REVIEW_WF, (w) => (w.nodes[1].task_template_id = TASK_TEMPLATE)),
    )
    const info = buildReferenceIndex(ws).levelOf(refOf(ws, 'npqs', 'workflow', REVIEW))
    expect(info).toEqual({
      level: 'task',
      pinned: false,
      reasons: [`task template "${TASK_TEMPLATE}" runs it as its workflow_id`],
    })
  })

  it('Decision: a pin still wins; non-workflows and missing refs are unknown', async () => {
    const ws = await loadVariant('workspace-npqs')
    const pinned = buildReferenceIndex(ws, new Map([[NPQS_REVIEW_WF, 'macro' as const]]))
    expect(pinned.levelOf(refOf(ws, 'npqs', 'workflow', REVIEW))).toEqual({
      level: 'macro',
      pinned: true,
      reasons: ['the level is pinned'],
    })
    const index = buildReferenceIndex(ws)
    expect(index.levelOf(refOf(ws, 'npqs', 'task_template', TASK_TEMPLATE))).toEqual({
      level: 'unknown',
      pinned: false,
      reasons: [],
    })
    expect(index.levelOf({ bundle: 'npqs', kind: 'workflow', id: 'nothing-here', version: '' }).level).toBe('unknown')
  })

  it('Decision: no loaded workflow in any fixture is unknown or conflict', async () => {
    for (const fixture of [
      'workspace-npqs',
      'workspace-npqs-apply',
      'workspace-tnsw-macros',
      'workspace-tnsw-npqs',
      'workspace-trade-split',
    ]) {
      const ws = await loadVariant(fixture)
      const index = buildReferenceIndex(ws)
      for (const a of ws.bundles.flatMap((b) => b.artifacts)) {
        if (a.model?.kind !== 'workflow') continue
        expect(['macro', 'task'], `${fixture} ${a.ref.id}`).toContain(index.levelOf(a.ref).level)
      }
    }
  })
})
