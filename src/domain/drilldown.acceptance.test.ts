// Fixtures: test/fixtures/acceptance/workspace-npqs, workspace-tnsw-npqs and workspace-tnsw-macros (see SOURCES.md in
// each), opened over a memory store. AT-N5 scans the repository's own src/ files.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Artifact } from '@/domain/artifacts/types'
import { buildReferenceIndex, type Reference } from '@/domain/references'
import { findArtifact, type Workspace } from '@/domain/workspace'
import {
  HOST_BUNDLE,
  KIND_LABELS,
  assignFieldReferences,
  linkState,
  nodeDrill,
  notFoundMessage,
  referenceAt,
  targetOf,
  usedBy,
} from '@/domain/drilldown'
import { loadFixture } from '@/test/acceptance/canvasApp'
import { addStep, BUILTIN_TASK_TYPES } from '@/test/acceptance/pluginFixtures'

const SRC = resolve(import.meta.dirname, '..')

const MACRO_WF = 'npqs/npqs_visual_sample_draw/workflow.json'
const REVIEW_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'
const OFFICER_REVIEW = 'npqs/npqs_visual_sample_draw/officer_review.json'
const OFFICER_DRAW = 'tnsw/npqs/4-0b-visual_sample_draw_at_site/officer_draw.json'

const ref = (bundle: string, kind: string, id: string) => ({ bundle, kind, id, version: '' })

function artifactOf(ws: Workspace, bundle: string, kind: string, id: string): Artifact {
  const a = findArtifact(ws, { bundle, kind, id })
  expect(a, `${bundle}/${kind}/${id}`).toBeDefined()
  return a!
}

function nodeIndex(workflow: Artifact, id: string): number {
  if (workflow.model?.kind !== 'workflow') throw new Error(`${workflow.path} is not a loaded workflow`)
  const i = workflow.model.value.nodes.findIndex((n) => n.id === id)
  expect(i, `node ${id}`).toBeGreaterThanOrEqual(0)
  return i
}

/** The one outgoing reference of `from` that holds `pointer`. */
function referenceOf(ws: Workspace, from: Artifact, pointer: string): Reference {
  const r = referenceAt(buildReferenceIndex(ws), from.ref, pointer)
  expect(r, `reference at ${from.ref.id}${pointer}`).toBeDefined()
  return r!
}

/** A hand-made reference for assignFieldReferences, which looks only at the pointers. */
function fakeReference(pointer: string, targetId = pointer): Reference {
  return {
    from: ref('b', 'subtask_template', 's'),
    pointer,
    targetId,
    targetKinds: ['workflow'],
    targetBundle: 'b',
    pointers: [pointer],
    target: null,
  }
}

describe('AT-N5: no plugin name in the drill-down code', () => {
  /** The files the design adds or changes under src/, plus any other non-test file in src/task/. */
  const DESIGN_FILES = [
    'domain/drilldown.ts',
    'domain/renderSummary.ts',
    'task/TaskView.tsx',
    'task/TaskTemplatePanel.tsx',
    'task/RenderConfigSummary.tsx',
    'task/StepInspector.tsx',
    'task/ReferenceLink.tsx',
    'task/UsedByRow.tsx',
    'workspace/viewStack.ts',
    'workspace/Breadcrumbs.tsx',
    'canvas/WorkflowView.tsx',
    'canvas/WorkflowCanvas.tsx',
    'canvas/Inspector.tsx',
    'App.tsx',
  ]
  const NAMES = [...BUILTIN_TASK_TYPES, 'authz', 'payload_schema', 'notification']
  const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const literal = (name: string): RegExp => {
    const n = escape(name)
    return new RegExp(`'[^'\\n]*\\b${n}\\b[^'\\n]*'|"[^"\\n]*\\b${n}\\b[^"\\n]*"|\`[^\`\\n]*\\b${n}\\b[^\`\\n]*\``)
  }

  function taskFiles(): string[] {
    const dir = join(SRC, 'task')
    if (!existsSync(dir)) return []
    const out: string[] = []
    const walk = (d: string) => {
      for (const entry of readdirSync(d)) {
        const full = join(d, entry)
        if (statSync(full).isDirectory()) walk(full)
        else out.push(relative(SRC, full).split('\\').join('/'))
      }
    }
    walk(dir)
    return out.filter((p) => /\.(ts|tsx)$/.test(p) && !/\.test\.tsx?$/.test(p))
  }

  it('AT-N5: the built-in task types and authz, payload_schema, notification never appear as string literals', () => {
    const files = [...new Set([...DESIGN_FILES, ...taskFiles()])]
    const missing = files.filter((p) => !existsSync(join(SRC, p)))
    expect(missing, 'files the design adds').toEqual([])

    const offenders: string[] = []
    for (const path of files) {
      const text = readFileSync(join(SRC, path), 'utf8')
      for (const name of NAMES) if (literal(name).test(text)) offenders.push(`${path}: ${name}`)
    }
    expect(offenders).toEqual([])
  })
})

describe('Design: not-found text and kind labels', () => {
  it('Design: KIND_LABELS and HOST_BUNDLE', () => {
    expect(KIND_LABELS).toEqual({
      task_template: 'task template',
      subtask_template: 'step template',
      workflow: 'workflow',
      generic_template: 'template',
      static_data: 'static data',
      html_template: 'HTML template',
    })
    expect(HOST_BUNDLE).toBe('tnsw')
  })

  it('Design: notFoundMessage in a bundle, for a bundle not in the workspace, and with no bundle named', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-npqs')
    expect(notFoundMessage(workspace, ['task_template', 'subtask_template'], 'missing-template', 'npqs')).toBe(
      'not found: task template or step template missing-template in bundle npqs',
    )
    expect(notFoundMessage(workspace, ['workflow'], 'npqs_visual_sample_draw', 'fcau')).toBe(
      'not found: workflow npqs_visual_sample_draw: bundle fcau is not in the workspace',
    )
    expect(notFoundMessage(workspace, ['workflow'], 'npqs_visual_sample_draw', null)).toBe(
      'not found: workflow npqs_visual_sample_draw: no bundle is named',
    )
  })
})

describe('Design: linkState', () => {
  it('Design: a workflow link in one bundle is resolved with "Open workflow"', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-npqs')
    const template = artifactOf(workspace, 'tnsw', 'task_template', 'npqs-visual-sample-draw-at-site')
    const state = linkState(workspace, referenceOf(workspace, template, '/workflow_id'))
    expect(state.state).toBe('resolved')
    if (state.state !== 'resolved') return
    expect(state.artifact.path).toBe('tnsw/npqs/4-0b-visual_sample_draw_at_site/workflow.json')
    expect(state.open).toEqual({ screen: 'workflow', ref: ref('tnsw', 'workflow', 'npqs-visual-sample-draw-at-site') })
    expect(state.openLabel).toBe('Open workflow')
  })

  it('AT-7 (unit): officer_draw’s service_workflow_id is resolved in npqs with "Open the agency side"', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-npqs')
    const step = artifactOf(workspace, 'tnsw', 'subtask_template', 'npqs-visual-sample-draw--officer-draw')
    const state = linkState(workspace, referenceOf(workspace, step, '/plugin_properties/service_workflow_id'))
    expect(state.state).toBe('resolved')
    if (state.state !== 'resolved') return
    expect(state.artifact.path).toBe('npqs/npqs_visual_sample_draw/workflow.json')
    expect(state.open).toEqual({ screen: 'workflow', ref: ref('npqs', 'workflow', 'npqs_visual_sample_draw') })
    expect(state.openLabel).toBe('Open the agency side')
  })

  it('Design: a cross-bundle workflow link that does not start in tnsw reads "Open workflow in tnsw"', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-npqs', (files) => {
      addStep(files, 'npqs', 'npqs_back/ask_tnsw.json', {
        id: 'npqs-back--ask-tnsw',
        task_type: 'EXTERNAL_REVIEW',
        plugin_properties: {
          service_id: 'tnsw',
          path: '/api/v1/internal/cases/{caseId}/flows',
          service_workflow_id: 'npqs-visual-sample-draw-at-site',
        },
      })
    })
    const step = artifactOf(workspace, 'npqs', 'subtask_template', 'npqs-back--ask-tnsw')
    const state = linkState(workspace, referenceOf(workspace, step, '/plugin_properties/service_workflow_id'))
    expect(state.state).toBe('resolved')
    if (state.state !== 'resolved') return
    expect(state.openLabel).toBe('Open workflow in tnsw')
  })

  it('Design: a task template link reads "Open task"; a render config link has no open action', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const macro = artifactOf(workspace, 'npqs', 'workflow', 'npqs_visual_sample_draw')
    const i = nodeIndex(macro, 'review_application')
    const task = linkState(workspace, referenceOf(workspace, macro, `/nodes/${i}/task_template_id`))
    expect(task.state).toBe('resolved')
    if (task.state === 'resolved') expect(task.openLabel).toBe('Open task')

    const template = artifactOf(workspace, 'npqs', 'task_template', 'npqs-visual-sample-draw--review')
    const render = linkState(workspace, referenceOf(workspace, template, '/render_config_id'))
    expect(render.state).toBe('resolved')
    if (render.state !== 'resolved') return
    expect(render.open).toBeNull()
    expect(render.openLabel).toBeNull()
  })

  it('Design: a link to a file that fails to load is broken, never missing', async () => {
    const { workspace } = await loadFixture('workspace-npqs', (files) => {
      files[REVIEW_WF] = files[REVIEW_WF].split('\n').slice(0, 10).join('\n')
    })
    const template = artifactOf(workspace, 'npqs', 'task_template', 'npqs-visual-sample-draw--review')
    const reference = referenceOf(workspace, template, '/workflow_id')
    expect(reference.target).toBeNull()

    const found = targetOf(workspace, reference)
    expect(found?.path).toBe(REVIEW_WF)
    expect(found?.loadError).toBeTruthy()

    const state = linkState(workspace, reference)
    expect(state.state).toBe('broken')
    if (state.state === 'broken') expect(state.artifact.path).toBe(REVIEW_WF)
  })

  it('AT-N2 / AT-N3 (unit): missing in a bundle, and missing because the bundle is not in the workspace', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-npqs', (files) => {
      files[OFFICER_DRAW] = files[OFFICER_DRAW].replace('"service_id": "npqs"', '"service_id": "fcau"')
    })
    const template = artifactOf(workspace, 'tnsw', 'task_template', 'npqs-visual-sample-draw-at-site')
    expect(linkState(workspace, referenceOf(workspace, template, '/render_config_id'))).toEqual({
      state: 'missing',
      message: 'not found: template npqs-sample-draw-at-site:render in bundle tnsw',
      bundleMissing: false,
    })

    const step = artifactOf(workspace, 'tnsw', 'subtask_template', 'npqs-visual-sample-draw--officer-draw')
    expect(linkState(workspace, referenceOf(workspace, step, '/plugin_properties/service_workflow_id'))).toEqual({
      state: 'missing',
      message: 'not found: workflow npqs_visual_sample_draw: bundle fcau is not in the workspace',
      bundleMissing: true,
    })
  })
})

describe('Design: nodeDrill', () => {
  it('Design: a macro TASK opens its task; a task-level TASK is a step; START is none', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const index = buildReferenceIndex(workspace)
    const macro = artifactOf(workspace, 'npqs', 'workflow', 'npqs_visual_sample_draw')
    const task = nodeDrill(workspace, index, macro, nodeIndex(macro, 'review_application'))
    expect(task.kind).toBe('task')
    if (task.kind === 'task') {
      expect(task.open).toEqual({
        screen: 'task',
        bundle: 'npqs',
        templateId: 'npqs-visual-sample-draw--review',
        kinds: ['task_template'],
      })
    }
    expect(nodeDrill(workspace, index, macro, nodeIndex(macro, 'start'))).toEqual({ kind: 'none' })

    const review = artifactOf(workspace, 'npqs', 'workflow', 'npqs-visual-sample-draw--review-workflow')
    const step = nodeDrill(workspace, index, review, nodeIndex(review, 'userform'))
    expect(step.kind).toBe('step')
    if (step.kind === 'step') expect(step.step?.path).toBe(OFFICER_REVIEW)
  })

  it('Design: a dangling TASK is a task in a workflow that is not task-level, and an empty step in a task-level one', async () => {
    const { workspace } = await loadFixture('workspace-npqs', (files) => {
      files[MACRO_WF] = files[MACRO_WF].replace(
        '"task_template_id": "npqs-visual-sample-draw--review"',
        '"task_template_id": "missing-template"',
      )
      files[REVIEW_WF] = files[REVIEW_WF].replace(
        '"task_template_id": "npqs-visual-sample-draw--officer-review"',
        '"task_template_id": "missing-step"',
      )
    })
    const index = buildReferenceIndex(workspace)
    const macro = artifactOf(workspace, 'npqs', 'workflow', 'npqs_visual_sample_draw')
    const dangling = nodeDrill(workspace, index, macro, nodeIndex(macro, 'review_application'))
    expect(dangling.kind).toBe('task')
    if (dangling.kind === 'task') {
      expect(dangling.open).toEqual({
        screen: 'task',
        bundle: 'npqs',
        templateId: 'missing-template',
        kinds: ['task_template', 'subtask_template'],
      })
    }

    const review = artifactOf(workspace, 'npqs', 'workflow', 'npqs-visual-sample-draw--review-workflow')
    expect(index.levelOf(review.ref).level).toBe('task')
    const step = nodeDrill(workspace, index, review, nodeIndex(review, 'userform'))
    expect(step.kind).toBe('step')
    if (step.kind === 'step') expect(step.step).toBeNull()
  })

  it('Design: a step template that fails to load is still a step, carrying its load error', async () => {
    const { workspace } = await loadFixture('workspace-npqs', (files) => {
      files[OFFICER_REVIEW] = files[OFFICER_REVIEW].split('\n').slice(0, 5).join('\n')
    })
    const index = buildReferenceIndex(workspace)
    const review = artifactOf(workspace, 'npqs', 'workflow', 'npqs-visual-sample-draw--review-workflow')
    const step = nodeDrill(workspace, index, review, nodeIndex(review, 'userform'))
    expect(step.kind).toBe('step')
    if (step.kind === 'step') {
      expect(step.step?.path).toBe(OFFICER_REVIEW)
      expect(step.step?.loadError).toBeTruthy()
    }
  })

  it('Design: a macro TASK that names a step template follows the found kind', async () => {
    const { workspace } = await loadFixture('workspace-npqs', (files) => {
      files[MACRO_WF] = files[MACRO_WF].replace(
        '"task_template_id": "npqs-visual-sample-draw--review"',
        '"task_template_id": "npqs-sample-draw--notify-decision"',
      )
    })
    const index = buildReferenceIndex(workspace)
    const macro = artifactOf(workspace, 'npqs', 'workflow', 'npqs_visual_sample_draw')
    const drill = nodeDrill(workspace, index, macro, nodeIndex(macro, 'review_application'))
    expect(drill.kind).toBe('step')
    if (drill.kind === 'step') expect(drill.step?.path).toBe('npqs/npqs_sample_draw/notify_decision.json')
  })

  it('AT-10 (unit): SAME_TEMPLATE with a missing workflow is a workflow drill with no open; DIFFERENT_TEMPLATES is runtime', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-macros')
    const index = buildReferenceIndex(workspace)
    const sltb = artifactOf(workspace, 'tnsw', 'workflow', 'sltb-blendsheet-approval')
    const same = nodeDrill(workspace, index, sltb, nodeIndex(sltb, 'customs_4_create_cdn'))
    expect(same.kind).toBe('workflow')
    if (same.kind === 'workflow') {
      expect(same.open).toBeNull()
      expect(same.reference.targetId).toBe('customs-cdn-branch-flow')
    }

    const trade = artifactOf(workspace, 'tnsw', 'workflow', 'trade-export')
    expect(nodeDrill(workspace, index, trade, nodeIndex(trade, 'trade_4_trigger_flows'))).toEqual({
      kind: 'runtime',
    })
  })
})

describe('Design: usedBy and referenceAt', () => {
  it('AT-8 (unit): the at-site workflow is used by the at-site task template through /workflow_id', async () => {
    const { workspace } = await loadFixture('workspace-tnsw-npqs')
    const index = buildReferenceIndex(workspace)
    const workflow = artifactOf(workspace, 'tnsw', 'workflow', 'npqs-visual-sample-draw-at-site')
    const users = usedBy(index, workflow.ref)
    expect(users.map((r) => [r.from, r.pointer])).toEqual([
      [ref('tnsw', 'task_template', 'npqs-visual-sample-draw-at-site'), '/workflow_id'],
    ])
    // The macro workflow is started by no task template.
    const macro = artifactOf(workspace, 'npqs', 'workflow', 'npqs_visual_sample_draw')
    expect(usedBy(index, macro.ref)).toEqual([])
    expect(referenceAt(index, workflow.ref, '/nodes/9/task_template_id')).toBeUndefined()
  })
})

describe('Design: assignFieldReferences', () => {
  it('Design: each reference goes to its deepest matching field; /a does not take /ab; unmatched go to other', () => {
    const exact = fakeReference('/plugin_properties/a')
    const nested = fakeReference('/plugin_properties/a/x/0')
    const deeper = fakeReference('/plugin_properties/a/x/1/y')
    const sibling = fakeReference('/plugin_properties/ab')
    const stray = fakeReference('/plugin_properties/zzz')
    const { byField, other } = assignFieldReferences(
      [exact, nested, deeper, sibling, stray],
      ['/plugin_properties/a', '/plugin_properties/a/x/1', '/plugin_properties/ab'],
    )
    expect(byField.get('/plugin_properties/a')).toEqual([exact, nested])
    expect(byField.get('/plugin_properties/a/x/1')).toEqual([deeper])
    expect(byField.get('/plugin_properties/ab')).toEqual([sibling])
    expect(other).toEqual([stray])
  })

  it('Design: a reference held at several pointers is listed once per field', () => {
    const twice: Reference = {
      ...fakeReference('/plugin_properties/m/k1/0', 'wf'),
      pointers: ['/plugin_properties/m/k1/0', '/plugin_properties/m/k2/0'],
    }
    const { byField, other } = assignFieldReferences([twice], ['/plugin_properties/m'])
    expect(byField.get('/plugin_properties/m')).toEqual([twice])
    expect(other).toEqual([])
  })
})
