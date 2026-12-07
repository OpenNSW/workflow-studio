// @vitest-environment node
// Acceptance tests for #7 (validate workflows against TNSW's load-time rules), unit layer: the React-free validator
// over a workspace in a memory store. Fixtures: test/fixtures/acceptance/workspace-npqs, workspace-npqs-apply,
// workspace-tnsw-macros, workspace-tnsw-npqs and workspace-trade-split (see SOURCES.md in each); each broken variant
// is the fixture with the one change the case describes, made in memory.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { findEntry } from '@/domain/plugins/catalogue'
import { openWorkspace } from '@/domain/workspace'
import { validateArtifacts } from '@/domain/validation/validate'
import type { Problem } from '@/domain/validation/problem'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import { BUILTIN_TASK_TYPES } from '@/test/acceptance/pluginFixtures'
import {
  APPLY_WF,
  NPQS_MACRO_WF,
  NPQS_NOTIFY,
  NPQS_RENDER,
  NPQS_REVIEW_WF,
  NPQS_TASK_TEMPLATE,
  NPQS_WF,
  SLTB_WF,
  added,
  brief,
  checkedRefs,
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

const MACRO = 'npqs_visual_sample_draw'
const REVIEW = 'npqs-visual-sample-draw--review-workflow'
const APPLY = 'npqs-apply-phyto-cert'
const SLTB = 'sltb-blendsheet-approval'
const NPQS_MACRO = 'npqs-export-phytosanitary-reg'

/** Validates one artifact of `fixture` (with `edit` applied). */
async function validateOne(
  fixture: string,
  bundle: string,
  kind: string,
  id: string,
  edit?: (files: Files) => void,
): Promise<Problem[]> {
  const ws = await loadVariant(fixture, edit)
  return validateArtifacts(ws, [refOf(ws, bundle, kind, id)])
}

const macroWorkflow = (edit?: (files: Files) => void) => validateOne('workspace-npqs', 'npqs', 'workflow', MACRO, edit)
const applyWorkflow = (edit?: (files: Files) => void) =>
  validateOne('workspace-npqs-apply', 'tnsw', 'workflow', APPLY, edit)

/** The one problem matching `where`, with a readable failure. */
function one(ps: readonly Problem[], where: (p: Problem) => boolean, what: string): Problem {
  const found = ps.filter(where)
  expect(found, `${what} in:\n${show(ps)}`).toHaveLength(1)
  return found[0]
}

describe('AT-1: clean fixtures have no errors', () => {
  it('AT-1: npqs, npqs-apply and trade-split have no error and only the HSCODE no_descriptor warning; tnsw-npqs has exactly the missing render config', async () => {
    for (const fixture of ['workspace-npqs', 'workspace-npqs-apply', 'workspace-trade-split']) {
      const ws = await loadVariant(fixture)
      const refs = checkedRefs(ws)
      expect(refs.length, fixture).toBeGreaterThan(0)
      const problems = validateArtifacts(ws, refs)
      expect(errorsOf(problems), `${fixture}:\n${show(problems)}`).toEqual([])
      const warnings = warningsOf(problems)
      if (fixture === 'workspace-trade-split') {
        expect(warnings.map(brief), show(warnings)).toEqual([
          {
            severity: 'warning',
            code: 'no_descriptor',
            id: 'trade-prepare-split-items--transform',
            pointer: expect.any(String) as string,
          },
        ])
        expect(warnings[0].artifact.kind).toBe('subtask_template')
        expect(warnings[0].message).toContain('HSCODE_SPLIT_BUILDER')
      } else {
        expect(warnings, `${fixture}:\n${show(warnings)}`).toEqual([])
      }
    }

    const ws = await loadVariant('workspace-tnsw-npqs')
    const errors = errorsOf(validateArtifacts(ws, checkedRefs(ws)))
    expect(errors, show(errors)).toHaveLength(1)
    expect(errors[0].artifact).toMatchObject({
      bundle: 'tnsw',
      kind: 'task_template',
      id: 'npqs-visual-sample-draw-at-site',
    })
    expect(errors[0].pointer).toBe('/render_config_id')
    expect(errors[0].path).toBe('tnsw/npqs/4-0b-visual_sample_draw_at_site/task_template.json')
    expect(errors[0].message).toContain('npqs-sample-draw-at-site:render')
  })
})

describe('AT-3: an edge to a missing node', () => {
  it('AT-3: e2 → finish is one error on edge e2 at /edges/1/target_id, naming finish, citing core’s workflow start', async () => {
    const problems = await macroWorkflow((f) => rewriteWorkflow(f, NPQS_WF, (w) => (w.edges[1].target_id = 'finish')))
    const errors = errorsOf(problems)
    expect(errors, show(problems)).toHaveLength(1)
    const e = errors[0]
    expect(e).toMatchObject({
      severity: 'error',
      code: 'edge_missing_node',
      path: NPQS_WF,
      pointer: '/edges/1/target_id',
      edgeId: 'e2',
      edgeIndex: 1,
    })
    expect(e.artifact).toMatchObject({ bundle: 'npqs', kind: 'workflow', id: MACRO })
    expect(e.message).toMatch(/\bfinish\b/)
    expect(e.source.repo).toBe('core')
    expect(e.source.file).toMatch(/workflow\.go/)
    expect(e.source.symbol).toContain('GraphInterpreterWorkflow')
  })
})

describe('AT-4: START rules', () => {
  it('AT-4: (a) no START is one workflow-level error; (b) a second START is one warning on start2 naming start; (c) a START with no out-edge is one error on start', async () => {
    const a = await macroWorkflow((f) =>
      rewriteWorkflow(f, NPQS_WF, (w) => {
        w.nodes = w.nodes.filter((n) => n.id !== 'start')
        w.edges = w.edges.filter((e) => e.id !== 'e1')
      }),
    )
    expect(errorsOf(a), show(a)).toHaveLength(1)
    const noStart = errorsOf(a)[0]
    expect(noStart.code).toBe('no_start')
    expect(noStart.message).toMatch(/no START node/)
    expect(noStart.nodeId).toBeUndefined()
    expect(noStart.edgeId).toBeUndefined()

    const b = await macroWorkflow((f) =>
      rewriteWorkflow(f, NPQS_WF, (w) => {
        w.nodes.push({ id: 'start2', type: 'START' })
        w.edges.push({ id: 'e9', source_id: 'start2', target_id: 'end' })
      }),
    )
    expect(errorsOf(b), show(b)).toEqual([])
    expect(b, show(b)).toHaveLength(1)
    expect(b[0]).toMatchObject({ severity: 'warning', code: 'extra_start', nodeId: 'start2', nodeIndex: 3 })
    expect(b[0].message).toMatch(/(^|[^\w])start([^\w]|$)/)

    const c = await macroWorkflow((f) =>
      rewriteWorkflow(f, NPQS_WF, (w) => (w.edges = w.edges.filter((e) => e.id !== 'e1'))),
    )
    expect(errorsOf(c), show(c)).toHaveLength(1)
    expect(errorsOf(c)[0]).toMatchObject({ code: 'start_no_out_edge', nodeId: 'start', nodeIndex: 0 })
  })
})

describe('AT-5: duplicate and empty ids', () => {
  it('AT-5: a repeated node id, a repeated edge id and the edges that named the renamed node are each an error where they are', async () => {
    const problems = await applyWorkflow((f) =>
      rewriteWorkflow(f, APPLY_WF, (w) => {
        w.nodes.find((n) => n.id === 'review_gateway')!.id = 'officer_review'
        w.edges.find((e) => e.id === 'e3')!.id = 'e2'
      }),
    )
    const errors = errorsOf(problems)
    const at = (p: Problem) => `${p.code} ${p.pointer}`
    expect(errors.map(at).sort(), show(problems)).toEqual(
      [
        'duplicate_node_id /nodes/2/id',
        'duplicate_node_id /nodes/3/id',
        'duplicate_edge_id /edges/1/id',
        'duplicate_edge_id /edges/2/id',
        'edge_missing_node /edges/2/target_id',
        'edge_missing_node /edges/3/source_id',
        'edge_missing_node /edges/4/source_id',
      ].sort(),
    )
    for (const e of errors.filter((p) => p.code === 'duplicate_node_id')) expect(e.message).toContain('officer_review')
    for (const e of errors.filter((p) => p.code === 'duplicate_edge_id')) expect(e.message).toMatch(/\be2\b/)
    for (const e of errors.filter((p) => p.code === 'edge_missing_node')) expect(e.message).toContain('review_gateway')
    expect(errors.find((p) => p.pointer === '/edges/3/source_id')!.edgeId).toBe('e_approve')
    expect(errors.find((p) => p.pointer === '/edges/4/source_id')!.edgeId).toBe('e_needs_info')
  })
})

describe('AT-6: unknown types and missing config', () => {
  /** Puts `node` on the path between review_application and end: e2 → node, new edge e3 node → end. */
  const onPath = (node: Obj) => (f: Files) =>
    rewriteWorkflow(f, NPQS_WF, (w) => {
      w.nodes.push(node as { id: string; type: string })
      w.edges[1].target_id = node.id as string
      w.edges.push({ id: 'e3', source_id: node.id as string, target_id: 'end' })
    })

  it('AT-6: (a) type WAIT, (b) gateway_type INCLUSIVE_SPLIT and (c) a 0s TIMER are errors on their node, naming what is wrong', async () => {
    const a = await macroWorkflow((f) => rewriteWorkflow(f, NPQS_WF, (w) => (w.nodes[1].type = 'WAIT')))
    const wait = one(errorsOf(a), (p) => p.nodeId === 'review_application', 'an error on review_application')
    expect(wait.code).toBe('unknown_node_type')
    expect(wait.message).toContain('WAIT')

    const b = await macroWorkflow(onPath({ id: 'g', type: 'GATEWAY', gateway_type: 'INCLUSIVE_SPLIT' }))
    const g = one(
      errorsOf(b),
      (p) => p.nodeId === 'g' && p.code === 'unknown_gateway_type',
      'unknown_gateway_type on g',
    )
    expect(g.message).toContain('INCLUSIVE_SPLIT')

    const c = await macroWorkflow(onPath({ id: 't', type: 'TIMER', timer: { duration: '0s' } }))
    const t = one(errorsOf(c), (p) => p.nodeId === 't', 'an error on t')
    expect(t.code).toBe('timer_duration')
    expect(t.message).toMatch(/positive/i)
  })
})

describe('AT-7: out-edge counts', () => {
  it('AT-7: (a) a second out-edge of a TASK warns that only e2 is followed; (b) a second out-edge of an EXCLUSIVE_JOIN is an error; (c) a condition out of a TASK warns it is ignored', async () => {
    const a = await applyWorkflow((f) =>
      rewriteWorkflow(f, APPLY_WF, (w) =>
        w.edges.push({ id: 'e_extra', source_id: 'applicant_submission', target_id: 'end' }),
      ),
    )
    expect(errorsOf(a), show(a)).toEqual([])
    expect(a, show(a)).toHaveLength(1)
    expect(a[0]).toMatchObject({ severity: 'warning', code: 'extra_out_edges', nodeId: 'applicant_submission' })
    expect(a[0].message).toMatch(/\be2\b/)

    const ws = await loadVariant('workspace-tnsw-macros')
    const original = validateArtifacts(ws, [refOf(ws, 'tnsw', 'workflow', SLTB)])
    const b = await validateOne('workspace-tnsw-macros', 'tnsw', 'workflow', SLTB, (f) =>
      rewriteWorkflow(f, SLTB_WF, (w) =>
        w.edges.push({ id: 'e_join_extra', source_id: 'sltb_4_collection_join', target_id: 'end_success' }),
      ),
    )
    const join = one(added(original, b), (p) => p.nodeId === 'sltb_4_collection_join', 'a new problem on the join')
    expect(join).toMatchObject({ severity: 'error', code: 'out_edge_count' })
    expect(join.message).toMatch(/exactly 1/)
    expect(join.message).toMatch(/(^|[^\w])2([^\w]|$)/)

    const c = await applyWorkflow((f) => rewriteWorkflow(f, APPLY_WF, (w) => (w.edges[1].condition = 'true')))
    expect(c, show(c)).toHaveLength(1)
    expect(c[0]).toMatchObject({ severity: 'warning', code: 'ignored_condition', edgeId: 'e2', edgeIndex: 1 })
  })
})

describe('AT-8: paired gateways', () => {
  it('AT-8: (a) a PARALLEL_JOIN without gateway_node_id, (b) a path out of a batch region to END and (c) a BATCH_JOIN with mappings are errors; the originals have none', async () => {
    const ws = await loadVariant('workspace-tnsw-macros')
    const sltbOriginal = validateArtifacts(ws, [refOf(ws, 'tnsw', 'workflow', SLTB)])
    const npqsOriginal = validateArtifacts(ws, [refOf(ws, 'tnsw', 'workflow', NPQS_MACRO)])
    const pairing = /^(join_gateway_missing|batch_join_mappings|region_|join_split_missing|split_join_missing)/
    expect(
      [...sltbOriginal, ...npqsOriginal].filter((p) => pairing.test(p.code)),
      'the unbroken originals',
    ).toEqual([])

    const a = await validateOne('workspace-tnsw-macros', 'tnsw', 'workflow', SLTB, (f) =>
      rewriteWorkflow(f, SLTB_WF, (w) => {
        const join = w.nodes.find((n) => n.id === 'customs_post_cdn_join')!
        delete (join.parallel_join as Obj).gateway_node_id
      }),
    )
    const missing = one(
      added(sltbOriginal, a),
      (p) => p.nodeId === 'customs_post_cdn_join' && p.code === 'join_gateway_missing',
      'join_gateway_missing on customs_post_cdn_join',
    )
    expect(missing.severity).toBe('error')
    expect(missing.message).toContain('gateway_node_id')

    const b = await validateOne('workspace-tnsw-macros', 'tnsw', 'workflow', NPQS_MACRO, (f) =>
      rewriteWorkflow(f, NPQS_MACRO_WF, (w) =>
        w.edges.push({ id: 'e_leak', source_id: 'n4_0b_lab_resubmit_draw', target_id: 'end_success' }),
      ),
    )
    // n4_0b_lab_resubmit_draw is also inside route_split's region, which may report its own region_end.
    const leak = one(
      errorsOf(added(npqsOriginal, b)),
      (p) => p.code === 'region_end' && p.message.includes('lab_result_split'),
      'one region_end error naming lab_result_split',
    )
    expect(leak.nodeId).toBe('end_success')
    expect(leak.message).toContain('lab_result_split')
    expect(leak.message).toContain('end_success')

    const c = await validateOne('workspace-tnsw-macros', 'tnsw', 'workflow', NPQS_MACRO, (f) =>
      rewriteWorkflow(f, NPQS_MACRO_WF, (w) => {
        w.nodes.find((n) => n.id === 'lab_result_join')!.input_mapping = { 'npqs.userform': 'userform' }
      }),
    )
    const mappings = one(
      added(npqsOriginal, c),
      (p) => p.nodeId === 'lab_result_join',
      'a new problem on lab_result_join',
    )
    expect(mappings).toMatchObject({ severity: 'error', code: 'batch_join_mappings' })
    expect(mappings.message).toMatch(/mapping/i)
  })
})

describe('AT-9: level rules', () => {
  it('AT-9: (a) a PARALLEL_SPLIT in a task-level workflow, (b) a macro TASK naming a step template and (c) naming nothing are errors on the node', async () => {
    const a = await validateOne('workspace-npqs', 'npqs', 'workflow', REVIEW, (f) =>
      rewriteWorkflow(f, NPQS_REVIEW_WF, (w) => {
        const at = w.nodes.findIndex((n) => n.id === 'api_call')
        w.nodes.splice(
          at,
          0,
          { id: 'fork', type: 'GATEWAY', gateway_type: 'PARALLEL_SPLIT' },
          { id: 'join', type: 'GATEWAY', gateway_type: 'PARALLEL_JOIN', parallel_join: { gateway_node_id: 'fork' } },
        )
        w.edges = [
          ...w.edges.filter((e) => e.id !== 'e2'),
          { id: 'e_fork', source_id: 'userform', target_id: 'fork' },
          { id: 'e_branch', source_id: 'fork', target_id: 'join' },
          { id: 'e_join', source_id: 'join', target_id: 'api_call' },
        ]
      }),
    )
    const fork = one(errorsOf(a), (p) => p.code === 'task_level_parallel', 'task_level_parallel')
    expect(fork.nodeId).toBe('fork')
    expect(fork.message).toMatch(/parallel/i)
    expect(fork.source.repo).toBe('core')
    expect(fork.source.symbol).toContain('StartTask')

    const b = await macroWorkflow((f) =>
      rewriteWorkflow(f, NPQS_WF, (w) => (w.nodes[1].task_template_id = 'npqs-visual-sample-draw--officer-review')),
    )
    const wrongKind = one(errorsOf(b), (p) => p.nodeId === 'review_application', 'an error on review_application')
    expect(wrongKind.code).toBe('task_template_wrong_kind')
    expect(wrongKind.message).toMatch(/task template/i)

    const c = await macroWorkflow((f) =>
      rewriteWorkflow(f, NPQS_WF, (w) => (w.nodes[1].task_template_id = 'nothing-here')),
    )
    const nothing = one(errorsOf(c), (p) => p.nodeId === 'review_application', 'an error on review_application')
    expect(nothing.code).toBe('task_template_missing')
    expect(nothing.message).toContain('nothing-here')
  })
})

describe('AT-10: task template, step template and render config rules', () => {
  const TASK_ID = 'npqs-visual-sample-draw--review'
  const RENDER_ID = 'npqs-visual-sample-draw--review:render'

  it('AT-10: (a) an empty role, (b) a missing render config, (c) a missing service_id, (d) projector CHART and (e) an order $ref to no layout are reported where they are', async () => {
    const a = await validateOne('workspace-npqs', 'npqs', 'task_template', TASK_ID, (f) =>
      rewrite(f, NPQS_TASK_TEMPLATE, (v) => ((v.read as Obj).roles = ['officer', ''])),
    )
    const role = one(a, (p) => p.pointer === '/read/roles/1', 'a problem at /read/roles/1')
    expect(role.severity).toBe('error')
    expect(role.path).toBe(NPQS_TASK_TEMPLATE)

    const b = await validateOne('workspace-npqs', 'npqs', 'task_template', TASK_ID, (f) =>
      rewrite(f, NPQS_TASK_TEMPLATE, (v) => (v.render_config_id = 'missing:render')),
    )
    const render = one(b, (p) => p.pointer === '/render_config_id', 'a problem at /render_config_id')
    expect(render).toMatchObject({ severity: 'error', code: 'render_config_missing' })
    expect(render.message).toContain('missing:render')

    const ws = await loadVariant('workspace-npqs', (f) =>
      rewrite(f, NPQS_NOTIFY, (v) => delete (v.plugin_properties as Obj).service_id),
    )
    const c = validateArtifacts(ws, [refOf(ws, 'npqs', 'subtask_template', 'npqs-sample-draw--notify-decision')])
    // One problem at the pointer: the per-node re-check doesn't repeat what the input-free check reported.
    const serviceId = one(c, (p) => p.pointer === '/plugin_properties/service_id', 'one problem at service_id')
    expect(serviceId).toMatchObject({ severity: 'error', code: 'plugin_property', path: NPQS_NOTIFY })
    const descriptorSource = findEntry(ws.plugins, 'AUTH_API_CALL')!.descriptor.source
    expect(Object.values(serviceId.source).join(' ')).toContain(descriptorSource)

    const d = await validateOne('workspace-npqs', 'npqs', 'generic_template', RENDER_ID, (f) =>
      rewrite(f, NPQS_RENDER, (v) => (((v.sections as Obj).status_message as Obj).projector = 'CHART')),
    )
    const projector = one(d, (p) => p.pointer === '/sections/status_message/projector', 'a problem at the projector')
    expect(projector).toMatchObject({ severity: 'warning', code: 'projector_not_core', path: NPQS_RENDER })
    expect(errorsOf(d)).toEqual([])

    const e = await validateOne('workspace-npqs', 'npqs', 'generic_template', RENDER_ID, (f) =>
      rewrite(
        f,
        NPQS_RENDER,
        (v) => (v.states = { PENDING_USER: { actions: [{ command: 'submit' }], order: { $ref: '#/layouts/none' } } }),
      ),
    )
    const order = one(e, (p) => p.pointer === '/states/PENDING_USER/order', 'a problem at the order')
    expect(order).toMatchObject({ severity: 'error', code: 'order_ref_invalid' })
    expect(order.message).toMatch(/(^|[^\w])none([^\w]|$)/)
  })
})

describe('AT-11: a workspace descriptor clears the opaque-plugin warning', () => {
  it('AT-11: without a descriptor the step has one no_descriptor warning; with plugins/HSCODE_SPLIT_BUILDER.json it has none', async () => {
    const STEP = 'trade-prepare-split-items--transform'
    const without = await validateOne('workspace-trade-split', 'tnsw', 'subtask_template', STEP)
    expect(without, show(without)).toHaveLength(1)
    expect(without[0]).toMatchObject({ severity: 'warning', code: 'no_descriptor' })
    expect(without[0].message).toContain('HSCODE_SPLIT_BUILDER')

    // #4 AT-7's descriptor, written where #4's design puts workspace descriptors.
    const descriptor = {
      schema: 'workflow-studio/plugin@1.0',
      taskType: 'HSCODE_SPLIT_BUILDER',
      title: 'HSCODE_SPLIT_BUILDER title',
      description: '',
      source: 'acceptance test',
      mode: 'sync',
      states: [],
      outputNamespace: 'optional',
      properties: {
        type: 'object',
        required: ['mappings'],
        properties: {
          mappings: {
            type: 'object',
            additionalProperties: { type: 'array', items: { type: 'string', 'x-ref': { kind: 'workflow' } } },
          },
        },
      },
    }
    const files = fixtureFiles('workspace-trade-split')
    files['plugins/HSCODE_SPLIT_BUILDER.json'] = JSON.stringify(descriptor, null, 2) + '\n'
    const ws = await openWorkspace(createMemoryStore(files))
    expect(ws.plugins.problems).toEqual([])
    expect(findEntry(ws.plugins, 'HSCODE_SPLIT_BUILDER')).toBeDefined()
    expect(validateArtifacts(ws, [refOf(ws, 'tnsw', 'subtask_template', STEP)])).toEqual([])
  })
})

describe('AT-16: the largest workflow validates quickly', () => {
  it('AT-16: npqs-export-phytosanitary-reg (80 nodes, 111 edges) validates in under 50 ms on average over 10 runs', async () => {
    const ws = await loadVariant('workspace-tnsw-macros')
    const ref = refOf(ws, 'tnsw', 'workflow', NPQS_MACRO)
    const wf = ws.bundles[0].artifacts.find((a) => a.ref.id === NPQS_MACRO)!
    expect(wf.model?.kind === 'workflow' && [wf.model.value.nodes.length, wf.model.value.edges.length]).toEqual([
      80, 111,
    ])
    validateArtifacts(ws, [ref]) // a first run outside the timing, so module loading isn't measured
    const runs = 10
    const started = performance.now()
    let problems: Problem[] = []
    for (let i = 0; i < runs; i++) problems = validateArtifacts(ws, [ref])
    const mean = (performance.now() - started) / runs
    expect(problems.length).toBeGreaterThan(0) // the partial fixture's TASK nodes name templates it doesn't hold
    expect(mean).toBeLessThan(50)
  })
})

describe('AT-N4: no rule branches on a plugin name', () => {
  it('AT-N4: no source file of the validator holds a built-in task type name as a string literal', () => {
    const dir = resolve(import.meta.dirname)
    const sources: string[] = []
    const walk = (d: string) => {
      for (const entry of readdirSync(d)) {
        const full = join(d, entry)
        if (statSync(full).isDirectory()) walk(full)
        else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) sources.push(full)
      }
    }
    walk(dir)
    // The design's modules: problem, rules, context, goShape, duration, workflowRules, regions, templateRules,
    // renderRules, validate, overlay, saveGate, view.
    expect(sources.map((s) => s.slice(dir.length + 1)).sort()).toEqual(
      expect.arrayContaining([
        'problem.ts',
        'rules.ts',
        'validate.ts',
        'saveGate.ts',
        'workflowRules.ts',
        'templateRules.ts',
      ]),
    )
    const literal = new RegExp(`(['"\`])(${BUILTIN_TASK_TYPES.join('|')})\\1`)
    const hits = sources.flatMap((s) =>
      readFileSync(s, 'utf8')
        .split('\n')
        .flatMap((line, i) => (literal.test(line) ? [`${s.slice(dir.length + 1)}:${i + 1}: ${line.trim()}`] : [])),
    )
    expect(hits).toEqual([])
  })
})
