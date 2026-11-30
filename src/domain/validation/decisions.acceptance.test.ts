// @vitest-environment node
// Acceptance tests for #7, unit layer: the spec's Decisions (orchestrator, 2026-11-27) and the approved design's
// rules that tests.md doesn't name. Fixtures: test/fixtures/acceptance/workspace-npqs, workspace-npqs-apply and
// workspace-tnsw-macros (see SOURCES.md in each), edited in memory per case.
import { describe, expect, it } from 'vitest'
import { findArtifact } from '@/domain/workspace'
import { validateArtifacts } from '@/domain/validation/validate'
import type { Problem } from '@/domain/validation/problem'
import {
  APPLY_REVIEWER_STEP,
  APPLY_WF,
  NPQS_MACRO_WF,
  NPQS_MANIFEST,
  NPQS_RENDER,
  NPQS_REVIEW_WF,
  NPQS_WF,
  TRADE_WF,
  added,
  errorsOf,
  loadVariant,
  refOf,
  rewrite,
  rewriteWorkflow,
  show,
  warningsOf,
  type Files,
  type Obj,
} from '@/test/acceptance/validationFixtures'

const REVIEW = 'npqs-visual-sample-draw--review-workflow'
const TASK_TEMPLATE = 'npqs-visual-sample-draw--review'
const TRADE = 'trade-export'
const SPLIT = 'trade_4_trigger_flows'

/** Drops the task template row that names the review workflow as its workflow_id. */
const unlinkReview = (f: Files) =>
  rewrite(f, NPQS_MANIFEST, (m) => {
    m.artifacts = (m.artifacts as Obj[]).filter((r) => !(r.kind === 'task_template' && r.id === TASK_TEMPLATE))
  })

async function tradeProblems(edit?: (f: Files) => void): Promise<Problem[]> {
  const ws = await loadVariant('workspace-tnsw-macros', edit)
  return validateArtifacts(ws, [refOf(ws, 'tnsw', 'workflow', TRADE)])
}

const onSplit = (ps: readonly Problem[]) => ps.filter((p) => p.nodeId === SPLIT)

describe('Decision: SPLIT_TASK out-edges, mode and failure_mode are warnings', () => {
  it('Decision: a second out-edge of trade_4_trigger_flows is a warning, not an error', async () => {
    const original = await tradeProblems()
    expect(onSplit(original), show(original)).toEqual([])
    const after = await tradeProblems((f) =>
      rewriteWorkflow(f, TRADE_WF, (w) => w.edges.push({ id: 'e_split_extra', source_id: SPLIT, target_id: 'end' })),
    )
    const fresh = onSplit(added(original, after))
    expect(fresh, show(after)).toHaveLength(1)
    expect(fresh[0]).toMatchObject({ severity: 'warning', code: 'extra_out_edges' })
    expect(fresh[0].message).toContain('e_trigger_to_end')
  })

  it('Decision: an unknown failure_mode is a warning', async () => {
    const original = await tradeProblems()
    const after = await tradeProblems((f) =>
      rewriteWorkflow(f, TRADE_WF, (w) => {
        ;(w.nodes.find((n) => n.id === SPLIT)!.split_task as Obj).failure_mode = 'STOP_SOMETIMES'
      }),
    )
    const fresh = onSplit(added(original, after))
    expect(fresh, show(after)).toHaveLength(1)
    expect(fresh[0]).toMatchObject({ severity: 'warning', code: 'split_failure_mode' })
    expect(fresh[0].message).toContain('STOP_SOMETIMES')
  })

  it('Decision: an unknown mode is a warning (and never an error with that code)', async () => {
    const original = await tradeProblems()
    const after = await tradeProblems((f) =>
      rewriteWorkflow(f, TRADE_WF, (w) => {
        ;(w.nodes.find((n) => n.id === SPLIT)!.split_task as Obj).mode = 'SOME_TEMPLATES'
      }),
    )
    const fresh = onSplit(added(original, after))
    const mode = fresh.filter((p) => p.code === 'split_mode_unknown')
    expect(mode, show(after)).toHaveLength(1)
    expect(mode[0].severity).toBe('warning')
    expect(mode[0].message).toContain('SOME_TEMPLATES')
  })
})

describe('Decision: a layout that isn’t a permutation is a warning', () => {
  it('Decision: layouts.compact lists one of three sections: a warning at /layouts/compact; the order $ref to it is valid', async () => {
    const ws = await loadVariant('workspace-npqs', (f) =>
      rewrite(f, NPQS_RENDER, (v) => {
        v.layouts = { compact: ['review_form'] }
        v.states = { PENDING_USER: { actions: [{ command: 'submit' }], order: { $ref: '#/layouts/compact' } } }
      }),
    )
    const problems = validateArtifacts(ws, [
      refOf(ws, 'npqs', 'generic_template', 'npqs-visual-sample-draw--review:render'),
    ])
    expect(errorsOf(problems), show(problems)).toEqual([])
    expect(problems, show(problems)).toHaveLength(1)
    expect(problems[0]).toMatchObject({ severity: 'warning', code: 'layout_not_permutation', path: NPQS_RENDER })
    expect(problems[0].pointer).toMatch(/^\/layouts\/compact/)
  })
})

describe('Decision: empty ids are errors', () => {
  it('Decision: an empty node id and an empty edge id are errors at their pointers', async () => {
    const ws = await loadVariant('workspace-npqs-apply', (f) =>
      rewriteWorkflow(f, APPLY_WF, (w) => {
        w.nodes.push({ id: '', type: 'END' })
        w.edges.push({ id: '', source_id: 'review_gateway', target_id: 'end' })
      }),
    )
    const problems = validateArtifacts(ws, [refOf(ws, 'tnsw', 'workflow', 'npqs-apply-phyto-cert')])
    const at = (pointer: string) => errorsOf(problems).filter((p) => p.pointer === pointer)
    expect(at('/nodes/5/id'), show(problems)).toHaveLength(1)
    expect(at('/nodes/5/id')[0].code).toBe('empty_id')
    expect(at('/edges/5/id'), show(problems)).toHaveLength(1)
    expect(at('/edges/5/id')[0].code).toBe('empty_id')
  })
})

describe('Decision: one level rule, the host’s', () => {
  it('Decision: an unpinned step workflow no task template names is checked as macro; its TASK errors say to pin or link it', async () => {
    const ws = await loadVariant('workspace-npqs', unlinkReview)
    const problems = validateArtifacts(ws, [refOf(ws, 'npqs', 'workflow', REVIEW)])
    const wrong = errorsOf(problems).filter((p) => p.code === 'task_template_wrong_kind')
    expect(wrong.map((p) => p.nodeId).sort(), show(problems)).toEqual(['api_call', 'userform'])
    for (const p of wrong) {
      expect(p.message).toMatch(/pin/i)
      expect(p.message).toMatch(/task template/i)
    }
    expect(problems.map((p) => p.code as string)).not.toContain('level_unknown')
  })

  it('Decision: a pin that contradicts the workflow_id evidence is a warning, and the rules follow the pin', async () => {
    // Pinned task while no task template names it: a warning that says to link it; no wrong-kind errors.
    const unlinked = await loadVariant('workspace-npqs', unlinkReview)
    const reviewPath = findArtifact(unlinked, { bundle: 'npqs', kind: 'workflow', id: REVIEW })!.path
    expect(reviewPath).toBe(NPQS_REVIEW_WF)
    const asTask = validateArtifacts(unlinked, [refOf(unlinked, 'npqs', 'workflow', REVIEW)], {
      pins: new Map([[NPQS_REVIEW_WF, 'task' as const]]),
    })
    expect(errorsOf(asTask), show(asTask)).toEqual([])
    const linkIt = warningsOf(asTask).filter((p) => p.code === 'level_pin_contradicts')
    expect(linkIt, show(asTask)).toHaveLength(1)
    expect(linkIt[0].message).toMatch(/link/i)
    expect(linkIt[0].message).toMatch(/task template/i)

    // Pinned macro while a task template names it: a warning; the macro rules apply to its TASK nodes.
    const linked = await loadVariant('workspace-npqs')
    const asMacro = validateArtifacts(linked, [refOf(linked, 'npqs', 'workflow', REVIEW)], {
      pins: new Map([[NPQS_REVIEW_WF, 'macro' as const]]),
    })
    expect(
      warningsOf(asMacro).filter((p) => p.code === 'level_pin_contradicts'),
      show(asMacro),
    ).toHaveLength(1)
    expect(errorsOf(asMacro).filter((p) => p.code === 'task_template_wrong_kind')).toHaveLength(2)

    // A pin that agrees with the evidence raises nothing.
    const agrees = validateArtifacts(linked, [refOf(linked, 'npqs', 'workflow', REVIEW)], {
      pins: new Map([[NPQS_REVIEW_WF, 'task' as const]]),
    })
    expect(agrees, show(agrees)).toEqual([])
  })

  it('Decision: the untouched macro still checks clean (TASK nodes starting task templates)', async () => {
    const ws = await loadVariant('workspace-npqs')
    expect(validateArtifacts(ws, [refOf(ws, 'npqs', 'workflow', 'npqs_visual_sample_draw')])).toEqual([])
    expect(NPQS_WF).toBe(findArtifact(ws, { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw' })!.path)
  })
})

describe('Decision: conditional plugin properties are checked with the node’s inputs, without duplicates', () => {
  const STEP = 'npqs-apply-phyto-cert--external-review'
  const dropPath = (f: Files) => rewrite(f, APPLY_REVIEWER_STEP, (v) => delete (v.plugin_properties as Obj).path)
  const dropReplyToken = (f: Files) =>
    rewriteWorkflow(f, APPLY_WF, (w) => {
      delete (w.nodes.find((n) => n.id === 'officer_review')!.input_mapping as Obj)['agency_token?']
    })

  it('Decision: replyToken mapped only optionally and no path: one warning in the step at /plugin_properties/path, no error on the node', async () => {
    const ws = await loadVariant('workspace-npqs-apply', dropPath)
    const step = validateArtifacts(ws, [refOf(ws, 'tnsw', 'subtask_template', STEP)])
    const path = step.filter((p) => p.pointer === '/plugin_properties/path')
    expect(path, show(step)).toHaveLength(1)
    expect(path[0]).toMatchObject({ severity: 'warning', code: 'plugin_property' })
    const wf = validateArtifacts(ws, [refOf(ws, 'tnsw', 'workflow', 'npqs-apply-phyto-cert')])
    expect(errorsOf(wf), show(wf)).toEqual([])
  })

  it('Decision: replyToken not mapped and no path: an error on officer_review’s input_mapping naming the step and path, and one error in the step', async () => {
    const ws = await loadVariant('workspace-npqs-apply', (f) => {
      dropPath(f)
      dropReplyToken(f)
    })
    const wf = validateArtifacts(ws, [refOf(ws, 'tnsw', 'workflow', 'npqs-apply-phyto-cert')])
    const forNode = errorsOf(wf).filter((p) => p.code === 'plugin_property_for_node')
    expect(forNode, show(wf)).toHaveLength(1)
    expect(forNode[0]).toMatchObject({
      path: APPLY_WF,
      pointer: '/nodes/2/input_mapping',
      nodeId: 'officer_review',
      nodeIndex: 2,
    })
    expect(forNode[0].message).toContain(STEP)
    expect(forNode[0].message).toMatch(/(^|[^\w])path([^\w]|$)/)

    const step = validateArtifacts(ws, [refOf(ws, 'tnsw', 'subtask_template', STEP)])
    const path = step.filter((p) => p.pointer === '/plugin_properties/path')
    expect(path, show(step)).toHaveLength(1)
    expect(path[0].severity).toBe('error')
  })
})

describe('Decision: a BATCH_SPLIT with no work before its join is a warning', () => {
  const EMPTY_SPLIT = 'split has no work between it and its join; it only parks items that match no branch'

  async function npqsMacro(edit?: (f: Files) => void): Promise<Problem[]> {
    const ws = await loadVariant('workspace-tnsw-macros', edit)
    return validateArtifacts(ws, [refOf(ws, 'tnsw', 'workflow', 'npqs-export-phytosanitary-reg')])
  }

  it('Decision: visual_consignment_result_split, whose out-edges all go to its join, has one empty_batch_split warning', async () => {
    const problems = await npqsMacro()
    const at = problems.filter((p) => p.nodeId === 'visual_consignment_result_split')
    expect(at, show(problems)).toHaveLength(1)
    expect(at[0]).toMatchObject({
      severity: 'warning',
      code: 'empty_batch_split',
      message: EMPTY_SPLIT,
      path: NPQS_MACRO_WF,
    })
    // visual_sample_result_split has a branch through a node before its join: no warning there.
    expect(problems.filter((p) => p.nodeId === 'visual_sample_result_split' && p.code === 'empty_batch_split')).toEqual(
      [],
    )
    // The fixture's three empty splits, and never as an error.
    expect(
      problems
        .filter((p) => p.code === 'empty_batch_split')
        .map((p) => p.nodeId)
        .sort(),
    ).toEqual(['visual_consignment_result_split', 'visual_sample_escalated_result_split', 'visual_system_result_split'])
    expect(errorsOf(problems).filter((p) => p.code === 'empty_batch_split')).toEqual([])
  })

  it('Decision: a TASK between visual_consignment_result_split and its join on one branch clears the warning', async () => {
    const problems = await npqsMacro((f) =>
      rewriteWorkflow(f, NPQS_MACRO_WF, (w) => {
        w.nodes.push({ id: 'consign_fail_task', type: 'TASK', task_template_id: 'npqs-draw-sample' })
        const fail = w.edges.find((e) => e.id === 'e_vis_consign_fail')!
        fail.target_id = 'consign_fail_task'
        w.edges.push({
          id: 'e_consign_fail_task',
          source_id: 'consign_fail_task',
          target_id: 'visual_consignment_result_join',
        })
      }),
    )
    expect(
      problems.filter((p) => p.nodeId === 'visual_consignment_result_split' && p.code === 'empty_batch_split'),
      show(problems),
    ).toEqual([])
  })
})
