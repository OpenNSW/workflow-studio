// Acceptance tests for #6 (edit task templates and render configs), unit layer: the one React-free rule that decides
// whether a node without a usable template offers "Create task", "Create step" or nothing, and the default task id.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), edited in memory per case.
import { describe, expect, it } from 'vitest'
import type { Artifact } from '@/domain/artifacts/types'
import { buildReferenceIndex, type ReferenceIndex } from '@/domain/references'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { createActionFor, defaultTaskId } from '@/domain/templates/create'
import { loadFixture } from '@/test/acceptance/canvasApp'

const MACRO_WF = 'npqs/npqs_visual_sample_draw/workflow.json'
const REVIEW_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'
const TEMPLATE = 'npqs/npqs_visual_sample_draw/task_template.json'
const MANIFEST = 'npqs/manifest.json'

type Files = Record<string, string>
type Wf = { nodes: Record<string, unknown>[]; [k: string]: unknown }

/** Appends `node` to the workflow file at `path`. */
function addNode(files: Files, path: string, node: Record<string, unknown>): void {
  const wf = JSON.parse(files[path]) as Wf
  wf.nodes.push(node)
  files[path] = JSON.stringify(wf, null, 2) + '\n'
}

function workflow(ws: Workspace, id: string): Artifact {
  const a = findArtifact(ws, { bundle: 'npqs', kind: 'workflow', id })
  expect(a?.loadError, `workflow ${id}`).toBeNull()
  return a!
}

function indexOf(a: Artifact, nodeId: string): number {
  if (a.model?.kind !== 'workflow') throw new Error(`${a.path} is not a workflow`)
  const i = a.model.value.nodes.findIndex((n) => n.id === nodeId)
  expect(i, `node ${nodeId}`).toBeGreaterThanOrEqual(0)
  return i
}

async function actionFor(edit: (files: Files) => void, workflowId: string, nodeId: string) {
  const { workspace } = await loadFixture('workspace-npqs', edit)
  const wf = workflow(workspace, workflowId)
  return createActionFor(workspace, buildReferenceIndex(workspace), wf, indexOf(wf, nodeId))
}

const MACRO = 'npqs_visual_sample_draw'
const REVIEW = 'npqs-visual-sample-draw--review-workflow'

describe('Decision: createActionFor', () => {
  it('Decision: a macro TASK without task_template_id offers "task"', async () => {
    expect(
      await actionFor((f) => addNode(f, MACRO_WF, { id: 'inspect_goods', type: 'TASK' }), MACRO, 'inspect_goods'),
    ).toBe('task')
  })

  it('Decision: a task-level TASK without task_template_id offers "step"', async () => {
    expect(await actionFor((f) => addNode(f, REVIEW_WF, { id: 'stamp', type: 'TASK' }), REVIEW, 'stamp')).toBe('step')
  })

  it('Decision: a dangling task_template_id offers "task" at macro level and "step" at task level', async () => {
    expect(
      await actionFor(
        (f) => addNode(f, MACRO_WF, { id: 'inspect_goods', type: 'TASK', task_template_id: 'no-such-task' }),
        MACRO,
        'inspect_goods',
      ),
    ).toBe('task')
    expect(
      await actionFor(
        (f) => addNode(f, REVIEW_WF, { id: 'stamp', type: 'TASK', task_template_id: 'no-such-step' }),
        REVIEW,
        'stamp',
      ),
    ).toBe('step')
  })

  it('Decision: a task_template_id that is not a string reads as absent', async () => {
    expect(
      await actionFor(
        (f) => addNode(f, MACRO_WF, { id: 'inspect_goods', type: 'TASK', task_template_id: null }),
        MACRO,
        'inspect_goods',
      ),
    ).toBe('task')
  })

  it('Decision: a resolving id, or one naming a load-error artifact, offers nothing', async () => {
    expect(await actionFor(() => {}, MACRO, 'review_application')).toBeNull()
    expect(await actionFor(() => {}, REVIEW, 'api_call')).toBeNull()
    expect(
      await actionFor(
        (f) => {
          f[TEMPLATE] = f[TEMPLATE].split('\n').slice(0, 3).join('\n')
        },
        MACRO,
        'review_application',
      ),
    ).toBeNull()
  })

  it('Decision: non-TASK nodes offer nothing', async () => {
    expect(await actionFor(() => {}, MACRO, 'start')).toBeNull()
    expect(await actionFor(() => {}, MACRO, 'end')).toBeNull()
    expect(await actionFor(() => {}, REVIEW, 'start')).toBeNull()
  })

  it('Decision: a workflow of unknown level reads as macro and offers "task"', async () => {
    // Edit: a new workflow `orphan` (START, TASK lonely, END) that no task template runs, listed in the manifest.
    const edit = (f: Files) => {
      f['npqs/orphan/workflow.json'] =
        JSON.stringify(
          {
            id: 'orphan',
            nodes: [
              { id: 'start', type: 'START' },
              { id: 'lonely', type: 'TASK' },
              { id: 'end', type: 'END' },
            ],
            edges: [
              { id: 'e1', source_id: 'start', target_id: 'lonely' },
              { id: 'e2', source_id: 'lonely', target_id: 'end' },
            ],
          },
          null,
          2,
        ) + '\n'
      const manifest = JSON.parse(f[MANIFEST]) as { artifacts: unknown[] }
      manifest.artifacts.push({ id: 'orphan', kind: 'workflow', version: '', path: 'orphan/workflow.json' })
      f[MANIFEST] = JSON.stringify(manifest, null, 2) + '\n'
    }
    const { workspace } = await loadFixture('workspace-npqs', edit)
    // #7's host rule reads an unlinked workflow as macro, never unknown; levelOf is stubbed so the case still covers an
    // unknown level (approved, 2026-11-30).
    const real = buildReferenceIndex(workspace)
    const index: ReferenceIndex = {
      ...real,
      levelOf: (ref) => (ref.id === 'orphan' ? { level: 'unknown', pinned: false, reasons: [] } : real.levelOf(ref)),
    }
    const orphan = workflow(workspace, 'orphan')
    expect(index.levelOf(orphan.ref).level).toBe('unknown')
    expect(createActionFor(workspace, index, orphan, indexOf(orphan, 'lonely'))).toBe('task')
  })
})

describe('Spec: defaultTaskId', () => {
  it('Spec: the node id in kebab case', () => {
    expect(defaultTaskId('inspect_goods')).toBe('inspect-goods')
    expect(defaultTaskId('Inspect Goods')).toBe('inspect-goods')
    expect(defaultTaskId('stamp')).toBe('stamp')
  })
})
