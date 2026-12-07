// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { validateArtifacts } from '@/domain/validation/validate'
import type { Problem } from '@/domain/validation/problem'
import {
  APPLY_REVIEWER_STEP,
  APPLY_WF,
  NPQS_REVIEW_WF,
  NPQS_WF,
  loadVariant,
  refOf,
  rewrite,
  rewriteWorkflow,
  show,
  type Files,
  type Obj,
  type WfNode,
} from '@/test/acceptance/validationFixtures'

const APPLY = 'npqs-apply-phyto-cert'
const MACRO = 'npqs_visual_sample_draw'
const REVIEW = 'npqs-visual-sample-draw--review-workflow'

async function check(
  fixture: string,
  bundle: string,
  id: string,
  edit: (f: Files) => void,
  pins?: Map<string, 'macro' | 'task'>,
): Promise<Problem[]> {
  const ws = await loadVariant(fixture, edit)
  return validateArtifacts(ws, [refOf(ws, bundle, 'workflow', id)], { pins })
}

const macro = (edit: (f: Files) => void) => check('workspace-npqs', 'npqs', MACRO, edit)
const codesOf = (ps: readonly Problem[]): string[] => ps.map((p) => `${p.severity}:${p.code}`)

/** Puts `node` between review_application and end: e2 → node, node → end. */
const onPath = (node: Obj) => (f: Files) =>
  rewriteWorkflow(f, NPQS_WF, (w) => {
    w.nodes.push(node as WfNode)
    w.edges[1].target_id = node.id as string
    w.edges.push({ id: 'e3', source_id: node.id as string, target_id: 'end' })
  })

describe('workflowRules', () => {
  it('finds nothing in the fixtures as they are', async () => {
    expect(await macro(() => undefined)).toEqual([])
    expect(await check('workspace-npqs', 'npqs', REVIEW, () => undefined)).toEqual([])
    expect(await check('workspace-npqs-apply', 'tnsw', APPLY, () => undefined)).toEqual([])
  })

  it('reports a member core decodes as a string that is a number', async () => {
    const ps = await macro(onPath({ id: 't', type: 'TIMER', timer: { duration: 5 } }))
    expect(ps.filter((p) => p.code === 'wrong_json_type').map((p) => p.pointer)).toEqual(['/nodes/3/timer/duration'])
  })

  describe('timers and signalling', () => {
    it.each([
      ['a missing block', {}, '/nodes/3/timer'],
      ['an empty duration', { timer: { duration: '' } }, '/nodes/3/timer/duration'],
      ['not a duration', { timer: { duration: 'soon' } }, '/nodes/3/timer/duration'],
      ['a negative duration', { timer: { duration: '-5s' } }, '/nodes/3/timer/duration'],
    ])('reports %s', async (_name, extra, pointer) => {
      const ps = await macro(onPath({ id: 't', type: 'TIMER', ...extra }))
      expect(ps.filter((p) => p.code === 'timer_duration').map((p) => p.pointer)).toEqual([pointer])
    })

    it('accepts a positive duration', async () => {
      expect(await macro(onPath({ id: 't', type: 'TIMER', timer: { duration: '1h30m' } }))).toEqual([])
    })

    it('checks the signaling block, its name and its type', async () => {
      const bad = await macro(onPath({ id: 's', type: 'SIGNALING', signaling: { type: 'SHOUT' } }))
      expect(bad.filter((p) => p.code === 'signaling_config').map((p) => p.pointer)).toEqual([
        '/nodes/3/signaling/signal_name',
        '/nodes/3/signaling/type',
      ])
      const none = await macro(onPath({ id: 's', type: 'SIGNALING' }))
      expect(none.filter((p) => p.code === 'signaling_config')).toHaveLength(1)
      const good = await macro(onPath({ id: 's', type: 'SIGNALING', signaling: { type: 'WAIT', signal_name: 'go' } }))
      expect(good).toEqual([])
    })
  })

  describe('SPLIT_TASK', () => {
    const split = (cfg: Obj | undefined) =>
      onPath({ id: 'sp', type: 'SPLIT_TASK', task_template_id: MACRO, ...(cfg ? { split_task: cfg } : {}) })
    const cfg = { mode: 'SAME_TEMPLATE', items_variable: 'x', failure_mode: 'FAIL_FAST' }

    it('needs its block and an items variable', async () => {
      expect((await macro(split(undefined))).filter((p) => p.code === 'split_task_config')).toHaveLength(1)
      const ps = await macro(split({ mode: 'SAME_TEMPLATE', failure_mode: 'FAIL_FAST' }))
      expect(ps.filter((p) => p.code === 'split_task_config').map((p) => p.pointer)).toEqual([
        '/nodes/3/split_task/items_variable',
      ])
    })

    it('requires the workflow to exist unless each item names its template', async () => {
      expect(codesOf(await macro(split(cfg)))).toEqual([])
      const missing = await macro(onPath({ id: 'sp', type: 'SPLIT_TASK', task_template_id: 'nope', split_task: cfg }))
      expect(codesOf(missing)).toEqual(['error:split_workflow_missing'])
      const different = await macro(
        onPath({ id: 'sp', type: 'SPLIT_TASK', split_task: { ...cfg, mode: 'DIFFERENT_TEMPLATES' } }),
      )
      expect(codesOf(different)).toEqual([])
    })
  })

  describe('out-edge counts', () => {
    it('warns of out-edges of END and of START beyond the first', async () => {
      const ps = await macro((f) =>
        rewriteWorkflow(f, NPQS_WF, (w) => {
          w.edges.push({ id: 'x1', source_id: 'end', target_id: 'start' })
          w.edges.push({ id: 'x2', source_id: 'start', target_id: 'end' })
        }),
      )
      expect(codesOf(ps).sort()).toEqual(['warning:end_out_edges', 'warning:extra_out_edges'])
    })

    it('requires exactly one out-edge of a TIMER, and some for a split gateway', async () => {
      const ps = await macro((f) => {
        onPath({ id: 't', type: 'TIMER', timer: { duration: '1s' } })(f)
        rewriteWorkflow(f, NPQS_WF, (w) => w.edges.push({ id: 'x', source_id: 't', target_id: 'start' }))
      })
      expect(ps.map((p) => p.code)).toContain('out_edge_count')
      const none = await macro((f) =>
        rewriteWorkflow(f, NPQS_WF, (w) => {
          w.nodes.push({ id: 'g', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' })
          w.edges[1].target_id = 'g'
        }),
      )
      expect(codesOf(none)).toEqual(['error:exclusive_split_no_out_edges'])
    })

    it('skips the counts for a node whose id is repeated', async () => {
      const ps = await macro((f) =>
        rewriteWorkflow(f, NPQS_WF, (w) => {
          w.nodes.push({ id: 'end', type: 'END' })
          w.edges.push({ id: 'x', source_id: 'end', target_id: 'start' })
        }),
      )
      expect(codesOf(ps)).toEqual(['error:duplicate_node_id', 'error:duplicate_node_id'])
    })
  })

  describe('conditions', () => {
    it('does not warn of a condition on the out-edge of a split gateway', async () => {
      const ps = await check('workspace-tnsw-macros', 'tnsw', 'npqs-export-phytosanitary-reg', () => undefined)
      expect(ps.filter((p) => p.code === 'ignored_condition')).toEqual([])
    })
  })

  describe('levels', () => {
    it('warns of child workflows in a task-level workflow', async () => {
      const ps = await check('workspace-npqs', 'npqs', REVIEW, (f) =>
        rewriteWorkflow(f, NPQS_REVIEW_WF, (w) => {
          w.nodes.push({ id: 'sig', type: 'SIGNALING', signaling: { type: 'EMIT', signal_name: 'go' } })
          w.edges[1].target_id = 'sig'
          w.edges.push({ id: 'e9', source_id: 'sig', target_id: w.nodes[2].id })
        }),
      )
      const found = ps.filter((p) => p.code === 'task_level_child_workflow')
      expect(found).toHaveLength(1)
      expect(found[0].severity).toBe('warning')
    })

    it('follows a pin that contradicts what names the workflow, and says so', async () => {
      const ps = await check('workspace-npqs', 'npqs', MACRO, () => undefined, new Map([[NPQS_WF, 'task']]))
      expect(ps.map((p) => p.code)).toContain('level_pin_contradicts')
      expect(ps.some((p) => p.code === 'task_template_wrong_kind')).toBe(true)
    })
  })

  describe('TASK nodes', () => {
    it('reports a TASK that names no template', async () => {
      const ps = await macro((f) => rewriteWorkflow(f, NPQS_WF, (w) => delete w.nodes[1].task_template_id))
      expect(codesOf(ps)).toEqual(['error:task_template_missing'])
      expect(ps[0].message).toMatch(/names no task template/)
    })
  })

  describe('node inputs against conditional plugin properties', () => {
    const noPath = (f: Files) => rewrite(f, APPLY_REVIEWER_STEP, (v) => delete (v.plugin_properties as Obj).path)

    it('is an error on the node when its inputs make the property required', async () => {
      const ps = await check('workspace-npqs-apply', 'tnsw', APPLY, (f) => {
        noPath(f)
        rewriteWorkflow(f, APPLY_WF, (w) => {
          delete (w.nodes.find((n) => n.id === 'officer_review')!.input_mapping as Obj)['agency_token?']
        })
      })
      expect(ps.map((p) => `${p.severity}:${p.code}:${p.pointer}`)).toEqual([
        'error:plugin_property_for_node:/nodes/2/input_mapping',
      ])
    })

    it('is a warning when the input is only optionally mapped', async () => {
      const ps = await check('workspace-npqs-apply', 'tnsw', APPLY, noPath)
      expect(ps.map((p) => `${p.severity}:${p.code}`)).toEqual(['warning:plugin_property_for_node'])
    })
  })

  it('names the file, the artifact and the source of every problem it reports', async () => {
    const ps = await macro(onPath({ id: 'x', type: 'WAIT' }))
    expect(ps.length, show(ps)).toBeGreaterThan(0)
    for (const p of ps) {
      expect(p.path).toBe(NPQS_WF)
      expect(p.source.file).not.toBe('')
      expect(p.artifact.id).toBe(MACRO)
    }
  })
})
