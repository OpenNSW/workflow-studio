// Unit cases from #20's design for groupWorkflows, run against the real domain: openWorkspace over a memory store holding
// test/fixtures/acceptance/workspace-npqs or workspace-tnsw-macros (see SOURCES.md in each), edited in memory per case.
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, type Workspace } from '@/domain/workspace'
import { buildReferenceIndex, type LevelInfo, type ReferenceIndex } from '@/domain/references'
import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import { fixtureFiles, MANIFEST, WF } from '@/test/acceptance/fixtureFiles'
import { groupWorkflows } from '@/workspace/workflowGroups'

const MACRO = 'npqs_visual_sample_draw'
const TASK_WF = 'npqs-visual-sample-draw--review-workflow'
const TASK_WF_PATH = 'npqs/npqs_visual_sample_draw/review_workflow.json'
const TEMPLATE = 'npqs-visual-sample-draw--review'
const TEMPLATE_PATH = 'npqs/npqs_visual_sample_draw/task_template.json'

async function open(name = 'workspace-npqs', edit?: (files: Record<string, string>) => void): Promise<Workspace> {
  const files = fixtureFiles(name)
  edit?.(files)
  return openWorkspace(createMemoryStore(files))
}

function workflowsOf(ws: Workspace, bundle = 'npqs'): Artifact[] {
  const b = ws.bundles.find((x) => x.name === bundle)
  expect(b, `bundle ${bundle}`).toBeDefined()
  return b!.artifacts.filter((a) => a.ref.kind === 'workflow')
}

type Row = { artifact: { ref: { id: string } } }
const ids = (rows: Row[]): string[] => rows.map((r) => r.artifact.ref.id)

function editManifest(
  files: Record<string, string>,
  change: (rows: Record<string, string>[]) => Record<string, string>[],
) {
  const manifest = JSON.parse(files[MANIFEST]) as { artifacts: Record<string, string>[] }
  manifest.artifacts = change(manifest.artifacts)
  files[MANIFEST] = `${JSON.stringify(manifest, null, 2)}\n`
}

/**
 * The real index with `levelOf` replaced. #7 makes levelOf follow the host rule, which never answers `unknown` or
 * `conflict` for a loaded workflow, so the cases that group those levels stub them (approved, 2026-11-30).
 */
function withLevels(index: ReferenceIndex, levelOf: (ref: ArtifactRef) => LevelInfo): ReferenceIndex {
  return { ...index, levelOf }
}

describe('groupWorkflows (design unit cases)', () => {
  it('splits npqs into macro then task, keeping the artifacts, with the task template that runs the task workflow', async () => {
    const ws = await open()
    const workflows = workflowsOf(ws)
    const groups = groupWorkflows(workflows, buildReferenceIndex(ws))

    expect(groups.map((g) => [g.key, g.title])).toEqual([
      ['macro', 'Macro workflows'],
      ['task', 'Task workflows'],
    ])
    const [macro, task] = groups
    expect(ids(macro.rows)).toEqual([MACRO])
    expect(macro.rows[0].artifact).toBe(workflows.find((w) => w.ref.id === MACRO))
    expect(macro.rows[0]).toMatchObject({ runBy: [], reason: null })
    expect(ids(task.rows)).toEqual([TASK_WF])
    expect(task.rows[0].artifact).toBe(workflows.find((w) => w.ref.id === TASK_WF))
    expect(task.rows[0]).toMatchObject({ runBy: [TEMPLATE], reason: null })
  })

  it('omits empty groups: a bundle with only a macro workflow has one group', async () => {
    const ws = await open('workspace-npqs', (files) =>
      editManifest(files, (rows) => rows.filter((r) => r.id !== TASK_WF)),
    )
    const groups = groupWorkflows(workflowsOf(ws), buildReferenceIndex(ws))
    expect(groups.map((g) => g.key)).toEqual(['macro'])
    expect(ids(groups[0].rows)).toEqual([MACRO])
  })

  it('returns no groups for no workflows', async () => {
    const ws = await open()
    expect(groupWorkflows([], buildReferenceIndex(ws))).toEqual([])
  })

  it('puts a workflow whose level is unknown under other, with the reason, in manifest order', async () => {
    const ws = await open('workspace-tnsw-macros')
    const workflows = workflowsOf(ws, 'tnsw')
    const index = withLevels(buildReferenceIndex(ws), () => ({ level: 'unknown', pinned: false, reasons: [] }))

    const groups = groupWorkflows(workflows, index)
    expect(groups.map((g) => [g.key, g.title])).toEqual([['other', 'Other workflows']])
    expect(ids(groups[0].rows)).toEqual(['trade-export', 'npqs-export-phytosanitary-reg', 'sltb-blendsheet-approval'])
    for (const row of groups[0].rows) {
      expect(row.runBy).toEqual([])
      expect(row.reason).toBe("Its level can't be told from its links.")
    }
  })

  it('puts a workflow that failed to load under other with no reason, after macro', async () => {
    const ws = await open('workspace-npqs', (files) => {
      files[TASK_WF_PATH] = files[TASK_WF_PATH].split('\n').slice(0, 6).join('\n')
    })
    const workflows = workflowsOf(ws)
    const broken = workflows.find((w) => w.ref.id === TASK_WF)!
    expect(broken.loadError).not.toBeNull()

    const groups = groupWorkflows(workflows, buildReferenceIndex(ws))
    expect(groups.map((g) => g.key)).toEqual(['macro', 'other'])
    expect(ids(groups[0].rows)).toEqual([MACRO])
    expect(groups[1].rows).toHaveLength(1)
    expect(groups[1].rows[0].artifact).toBe(broken)
    expect(groups[1].rows[0]).toMatchObject({ runBy: [], reason: null })
  })

  it('puts a conflicting workflow under other with "Its level is ambiguous: " and the reasons', async () => {
    // The task template runs the macro workflow, so no template runs the review workflow. The macro's level is stubbed
    // as a conflict and the review workflow's as task.
    const ws = await open('workspace-npqs', (files) => {
      files[TEMPLATE_PATH] = files[TEMPLATE_PATH].replace(`"workflow_id": "${TASK_WF}"`, `"workflow_id": "${MACRO}"`)
    })
    const workflows = workflowsOf(ws)
    const index = withLevels(buildReferenceIndex(ws), (ref) =>
      ref.id === MACRO
        ? {
            level: 'conflict',
            pinned: false,
            reasons: [`task template "${TEMPLATE}" runs it as its workflow_id`, 'its TASK nodes start task templates'],
          }
        : { level: 'task', pinned: false, reasons: ['its TASK nodes start subtask templates'] },
    )
    const macro = workflows.find((w) => w.ref.id === MACRO)!
    const level = index.levelOf(macro.ref)
    expect(level.level).toBe('conflict')

    const groups = groupWorkflows(workflows, index)
    expect(groups.map((g) => g.key)).toEqual(['task', 'other'])
    // The review workflow is task-level, but no template runs it.
    expect(ids(groups[0].rows)).toEqual([TASK_WF])
    expect(groups[0].rows[0].runBy).toEqual([])
    expect(ids(groups[1].rows)).toEqual([MACRO])
    expect(groups[1].rows[0]).toMatchObject({
      runBy: [],
      reason: `Its level is ambiguous: ${level.reasons.join('; ')}`,
    })
  })

  it('follows pins: a pinned task workflow no template names has no runBy; a pinned macro named by a template has none either', async () => {
    const ws = await open()
    const workflows = workflowsOf(ws)
    const pins = new Map<string, 'macro' | 'task'>([
      [WF, 'task'],
      [TASK_WF_PATH, 'macro'],
    ])
    const groups = groupWorkflows(workflows, buildReferenceIndex(ws, pins))
    expect(groups.map((g) => g.key)).toEqual(['macro', 'task'])
    expect(ids(groups[0].rows)).toEqual([TASK_WF])
    expect(groups[0].rows[0]).toMatchObject({ runBy: [], reason: null })
    expect(ids(groups[1].rows)).toEqual([MACRO])
    expect(groups[1].rows[0]).toMatchObject({ runBy: [], reason: null })
  })

  it('names every task template whose workflow_id runs a task workflow, distinct, in index order', async () => {
    const SECOND = 'npqs-visual-sample-draw--review-again'
    const SECOND_PATH = 'npqs_visual_sample_draw/task_template_again.json'
    const ws = await open('workspace-npqs', (files) => {
      files[`npqs/${SECOND_PATH}`] = files[TEMPLATE_PATH].replace(`"id": "${TEMPLATE}"`, `"id": "${SECOND}"`)
      editManifest(files, (rows) => [...rows, { id: SECOND, kind: 'task_template', version: '', path: SECOND_PATH }])
    })
    const workflows = workflowsOf(ws)
    const index = buildReferenceIndex(ws)
    const taskWf = workflows.find((w) => w.ref.id === TASK_WF)!
    const expected = [
      ...new Set(
        index
          .incoming(taskWf.ref)
          .filter((r) => r.pointer === '/workflow_id')
          .map((r) => r.from.id),
      ),
    ]
    expect([...expected].sort()).toEqual([TEMPLATE, SECOND].sort())

    const task = groupWorkflows(workflows, index).find((g) => g.key === 'task')!
    expect(ids(task.rows)).toEqual([TASK_WF])
    expect(task.rows[0].runBy).toEqual(expected)
  })
})
