// @vitest-environment node
// Acceptance tests for #5 (edit workflows), unit layer: creating a workflow and the palette, over a memory store wrapped
// to record every applyChange call.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there).
import { describe, expect, it } from 'vitest'
import { parseEditorMeta } from '@/domain/editorMeta'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { findEntry } from '@/domain/plugins/catalogue'
import { fixtureFiles, MANIFEST } from '@/test/acceptance/fixtureFiles'
import { spyStore } from '@/test/acceptance/spyStore'
import { createWorkflow, defaultWorkflowPath, newWorkflowParts } from '@/domain/workflowEdit/create'
import { NODE_PALETTE, paletteFor, templateChoices } from '@/domain/workflowEdit/palette'

const NEW_WF = 'npqs/npqs-new-flow/workflow.json'
const NEW_LAYOUT = 'npqs/npqs-new-flow/.layout/workflow.layout'

async function setup() {
  const files = fixtureFiles('workspace-npqs')
  const { store, calls } = spyStore(createMemoryStore(files))
  const ws = await openWorkspace(store)
  return { files, store, calls, ws }
}

describe('AT-6 (unit): create a workflow', () => {
  it('AT-6 (unit): newWorkflowParts is START start → END end by e1, with both positions and the level', () => {
    const { value, meta } = newWorkflowParts('npqs-new-flow', 'task')
    expect(value.id).toBe('npqs-new-flow')
    expect(value.nodes).toEqual([
      { id: 'start', type: 'START' },
      { id: 'end', type: 'END' },
    ])
    expect(value.edges).toEqual([{ id: 'e1', source_id: 'start', target_id: 'end' }])
    expect(meta.level).toBe('task')
    expect(meta.nodes.get('start')).toEqual({ x: 100, y: 100 })
    expect(meta.nodes.get('end')).toEqual({ x: 340, y: 100 })
    expect(newWorkflowParts('m', 'macro').meta.level).toBe('macro')
    expect(defaultWorkflowPath('npqs-new-flow')).toBe('npqs-new-flow/workflow.json')
  })

  it('AT-6 (unit): createWorkflow writes the workflow, its manifest row and its layout in one change', async () => {
    const { files, store, calls, ws } = await setup()
    const out = await createWorkflow(store, ws, {
      bundle: 'npqs',
      id: 'npqs-new-flow',
      level: 'task',
      path: defaultWorkflowPath('npqs-new-flow'),
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => w.path).sort()).toEqual([MANIFEST, NEW_LAYOUT, NEW_WF].sort())
    expect(out.ref).toEqual({ bundle: 'npqs', kind: 'workflow', id: 'npqs-new-flow', version: '' })

    const manifest = JSON.parse(store.files()[MANIFEST]) as { artifacts: unknown[] }
    const before = JSON.parse(files[MANIFEST]) as { artifacts: unknown[] }
    expect(manifest.artifacts).toEqual([
      ...before.artifacts,
      { id: 'npqs-new-flow', kind: 'workflow', version: '', path: 'npqs-new-flow/workflow.json' },
    ])
    expect(store.files()[MANIFEST]).toBe(JSON.stringify(manifest, null, 2) + '\n')

    const layout = parseEditorMeta(store.files()[NEW_LAYOUT])
    expect(layout?.level).toBe('task')
    expect([...layout!.nodes.keys()].sort()).toEqual(['end', 'start'])
    expect(findArtifact(out.applied.workspace, out.ref)?.loadError).toBeNull()
  })

  it('AT-6 (unit): an id already in the bundle is refused and nothing is written', async () => {
    const { store, calls, ws } = await setup()
    await expect(
      createWorkflow(store, ws, {
        bundle: 'npqs',
        id: 'npqs_visual_sample_draw',
        level: 'macro',
        path: defaultWorkflowPath('npqs_visual_sample_draw'),
      }),
    ).rejects.toBeInstanceOf(StudioError)
    expect(calls).toHaveLength(0)
  })
})

describe('AT-7 (unit): the palette by level and plugin', () => {
  it('AT-7 (unit): the five node types, labelled as the spec names them', () => {
    expect(NODE_PALETTE.map((e) => e.label)).toEqual([
      'START',
      'END',
      'TASK',
      'GATEWAY EXCLUSIVE_SPLIT',
      'GATEWAY EXCLUSIVE_JOIN',
    ])
    expect(NODE_PALETTE.map((e) => e.spec)).toEqual([
      { type: 'START' },
      { type: 'END' },
      { type: 'TASK' },
      { type: 'GATEWAY', gatewayType: 'EXCLUSIVE_SPLIT' },
      { type: 'GATEWAY', gatewayType: 'EXCLUSIVE_JOIN' },
    ])
  })

  it('AT-7 (unit): a task-level workflow gets step templates grouped by plugin, sorted by title; no task templates', async () => {
    const { ws } = await setup()
    const groups = paletteFor(ws, 'npqs', 'task')
    expect(groups.map((g) => g.key)).toEqual(['nodes', 'plugin:AUTH_API_CALL', 'plugin:USER_INPUT'])
    expect(groups[0].title).toBe('Node types')
    expect(groups[1].title).toBe(findEntry(ws.plugins, 'AUTH_API_CALL')!.descriptor.title)
    expect(groups[2].title).toBe(findEntry(ws.plugins, 'USER_INPUT')!.descriptor.title)
    const ids = (i: number) => groups[i].entries.map((e) => e.spec.taskTemplateId)
    expect(ids(1)).toEqual(['npqs-sample-draw--notify-decision'])
    expect(ids(2)).toEqual(['npqs-visual-sample-draw--officer-review'])
    expect(groups[1].entries[0]).toMatchObject({ kind: 'template', templateKind: 'subtask_template' })
    expect(groups[1].entries[0].spec).toEqual({ type: 'TASK', taskTemplateId: 'npqs-sample-draw--notify-decision' })
  })

  it('AT-7 (unit): a macro workflow gets the bundle’s task templates and no step templates', async () => {
    const { ws } = await setup()
    const groups = paletteFor(ws, 'npqs', 'macro')
    expect(groups.map((g) => g.key)).toEqual(['nodes', 'task_templates'])
    expect(groups[1].title).toBe('Task templates')
    expect(groups[1].entries.map((e) => e.spec.taskTemplateId)).toEqual(['npqs-visual-sample-draw--review'])
    expect(templateChoices(ws, 'npqs', 'macro')).toEqual([
      { id: 'npqs-visual-sample-draw--review', kind: 'task_template' },
    ])
    expect(templateChoices(ws, 'npqs', 'task')).toEqual([
      { id: 'npqs-sample-draw--notify-decision', kind: 'subtask_template' },
      { id: 'npqs-visual-sample-draw--officer-review', kind: 'subtask_template' },
    ])
  })

  it('AT-7 (unit): an unknown level offers both kinds of templates', async () => {
    const { ws } = await setup()
    const keys = paletteFor(ws, 'npqs', 'unknown').map((g) => g.key)
    expect(keys).toContain('task_templates')
    expect(keys).toContain('plugin:USER_INPUT')
    expect(keys).toContain('plugin:AUTH_API_CALL')
  })
})
