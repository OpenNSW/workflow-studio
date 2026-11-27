// @vitest-environment node
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there).
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, findArtifact, type Workspace } from '@/domain/workspace'
import { buildReferenceIndex } from '@/domain/references'
import { formatJson, DEFAULT_FORMAT_OPTIONS } from '@/domain/json/format'
import { parseJson, type JsonValue } from '@/domain/json/parse'
import { saveArtifact } from '@/domain/workspace'
import type { ArtifactKind } from '@/domain/artifacts/types'
import { fixtureFiles, prettierJson } from './fixtureFiles'

async function open(): Promise<Workspace> {
  return openWorkspace(createMemoryStore(fixtureFiles()))
}

function generic(ws: Workspace, id: string) {
  const a = findArtifact(ws, { bundle: 'npqs', kind: 'generic_template', id })
  expect(a, `generic_template ${id}`).toBeDefined()
  expect(a!.loadError).toBeNull()
  expect(a!.model?.kind).toBe('generic_template')
  return a!.model as Extract<NonNullable<typeof a>['model'], { kind: 'generic_template' }>
}

describe('AT-2: generic templates are told apart by shape', () => {
  it('AT-2: render config, forms and markdown template', async () => {
    const ws = await open()
    expect(generic(ws, 'npqs-visual-sample-draw--review:render').shape).toBe('render_config')
    expect(generic(ws, 'npqs-visual-sample-draw--officer-draw-form').shape).toBe('form')
    expect(generic(ws, 'npqs-apply-phyto-cert--officer-view-form').shape).toBe('form')
    expect(generic(ws, 'npqs-sample-draw--submission-view').shape).toBe('markdown')
  })
})

describe('AT-3: references resolve and workflow levels are inferred', () => {
  it('AT-3: macro workflow -> task template -> step workflow -> subtask templates, levels, no dangling', async () => {
    const ws = await open()
    const index = buildReferenceIndex(ws)
    const art = (kind: ArtifactKind, id: string) => {
      const a = findArtifact(ws, { bundle: 'npqs', kind, id })
      expect(a, `${kind} ${id}`).toBeDefined()
      return a!
    }
    const macro = art('workflow', 'npqs_visual_sample_draw')
    const review = art('task_template', 'npqs-visual-sample-draw--review')
    const stepWf = art('workflow', 'npqs-visual-sample-draw--review-workflow')

    // TASK node review_application -> task_template
    const taskRef = index.outgoing(macro.ref).find((r) => r.nodeId === 'review_application')
    expect(taskRef).toBeDefined()
    expect(taskRef!.targetId).toBe('npqs-visual-sample-draw--review')
    expect(taskRef!.target).toMatchObject({ bundle: 'npqs', kind: 'task_template', id: review.ref.id })
    expect(index.resolve('npqs', 'npqs-visual-sample-draw--review', 'task_template')?.path).toBe(review.path)

    // task_template.workflow_id -> step workflow
    const wfRef = index.outgoing(review.ref).find((r) => r.targetId === 'npqs-visual-sample-draw--review-workflow')
    expect(wfRef).toBeDefined()
    expect(wfRef!.target).toMatchObject({ bundle: 'npqs', kind: 'workflow', id: stepWf.ref.id })

    // step workflow TASK nodes -> subtask_templates
    const out = index.outgoing(stepWf.ref)
    for (const [nodeId, targetId] of [
      ['userform', 'npqs-visual-sample-draw--officer-review'],
      ['api_call', 'npqs-sample-draw--notify-decision'],
    ] as const) {
      const r = out.find((x) => x.nodeId === nodeId)
      expect(r, `node ${nodeId}`).toBeDefined()
      expect(r!.targetId).toBe(targetId)
      expect(r!.target).toMatchObject({ bundle: 'npqs', kind: 'subtask_template', id: targetId })
    }

    // incoming mirrors outgoing
    expect(index.incoming(review.ref).some((r) => r.from.id === 'npqs_visual_sample_draw')).toBe(true)

    expect(index.levelOf(macro.ref).level).toBe('macro')
    expect(index.levelOf(stepWf.ref).level).toBe('task')
    expect(index.dangling).toEqual([])
  })
})

describe('AT-6: unknown fields survive a save', () => {
  it('AT-6: x_future on the top level, a node and an edge keeps its value and key position', async () => {
    const source = `{
  "id": "unk-flow",
  "x_future": { "a": [1, 2] },
  "name": "Before",
  "nodes": [
    { "id": "start", "type": "START", "x_future": { "a": [1, 2] } },
    { "id": "end", "type": "END" }
  ],
  "edges": [{ "x_future": { "a": [1, 2] }, "id": "e1", "source_id": "start", "target_id": "end" }]
}
`
    const manifest = `{
  "artifacts": [
    {
      "id": "unk-flow",
      "kind": "workflow",
      "version": "",
      "path": "unk/workflow.json"
    }
  ]
}
`
    const store = createMemoryStore({ 'b/manifest.json': manifest, 'b/unk/workflow.json': source })
    const ws = await openWorkspace(store)
    const a = findArtifact(ws, { bundle: 'b', kind: 'workflow', id: 'unk-flow' })!
    expect(a.loadError).toBeNull()
    const value = (a.model as { value: Record<string, unknown> }).value
    await saveArtifact(store, ws, a.ref, { ...value, name: 'After' })

    const written = store.files()['b/unk/workflow.json']
    const expected = await prettierJson(source.replace('"Before"', '"After"'))
    expect(written).toBe(expected)

    const parsed = parseJson(written)
    expect(parsed.ok).toBe(true)
    const wf = (parsed as { ok: true; value: JsonValue }).value as {
      x_future: unknown
      nodes: Record<string, unknown>[]
      edges: Record<string, unknown>[]
    }
    const future = { a: [1, 2] }
    expect(Object.keys(wf)).toEqual(['id', 'x_future', 'name', 'nodes', 'edges'])
    expect(wf.x_future).toEqual(future)
    expect(Object.keys(wf.nodes[0])).toEqual(['id', 'type', 'x_future'])
    expect(wf.nodes[0].x_future).toEqual(future)
    expect(Object.keys(wf.edges[0])).toEqual(['x_future', 'id', 'source_id', 'target_id'])
    expect(wf.edges[0].x_future).toEqual(future)
  })

  it('AT-6: formatJson writes the same bytes for an unchanged document', async () => {
    const source = `{ "id": "x", "x_future": { "a": [1, 2] } }\n`
    const parsed = parseJson(source)
    expect(parsed.ok).toBe(true)
    const out = await formatJson((parsed as { ok: true; value: JsonValue }).value, source, DEFAULT_FORMAT_OPTIONS)
    expect(out).toBe(source)
  })
})
