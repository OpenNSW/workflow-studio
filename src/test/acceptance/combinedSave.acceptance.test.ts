// @vitest-environment node
// Acceptance tests for #14 (save a workflow and its layout in one change), unit layer: the domain over
// createMemoryStore, wrapped to record every applyChange call.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMemoryStore, etagOf, type MemoryStore } from '@/domain/memoryStore'
import {
  findArtifact,
  openWorkspace,
  prepareArtifactSave,
  prepareCreateArtifacts,
  saveArtifact,
  type NewArtifact,
  type Workspace,
} from '@/domain/workspace'
import { loadEditorMeta, prepareEditorMetaSave, saveEditorMeta, type WorkflowEditorMeta } from '@/domain/editorMeta'
import { applyPrepared, prepareChain, PENDING_ETAG } from '@/domain/change'
import { StudioError, type Change, type WorkspaceStore } from '@/domain/storage'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { fixtureFiles, MANIFEST, WF } from './fixtureFiles'

const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'
const WF_REF: ArtifactRef = { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw', version: '' }

/** A memory store whose applyChange calls are all recorded, including ones that throw. */
function recording(store: MemoryStore): { wrapped: WorkspaceStore; calls: Change[] } {
  const calls: Change[] = []
  const wrapped: WorkspaceStore = {
    listBundles: () => store.listBundles(),
    read: (paths) => store.read(paths),
    applyChange: (change) => {
      calls.push(structuredClone(change))
      return store.applyChange(change)
    },
  }
  return { wrapped, calls }
}

async function setup(files: Record<string, string> = fixtureFiles()) {
  const store = createMemoryStore(files)
  const ws = await openWorkspace(store)
  const { wrapped, calls } = recording(store)
  return { original: files, store, ws, wrapped, calls }
}

function workflowValue(ws: Workspace, ref: ArtifactRef = WF_REF): Record<string, unknown> {
  const a = findArtifact(ws, ref)
  expect(a, ref.id).toBeDefined()
  expect(a!.loadError).toBeNull()
  return (a!.model as { value: Record<string, unknown> }).value
}

function positions(entries: [string, number, number][]): WorkflowEditorMeta {
  return { nodes: new Map(entries.map(([id, x, y]) => [id, { x, y }])) }
}

const AT1_META = positions([
  ['start', 10, 20],
  ['review_application', 200, 20],
  ['end', 400, 20],
])

/** Every etag a workspace holds: each bundle's manifest source and each artifact's source. */
function etagsOf(ws: Workspace): string[] {
  return ws.bundles.flatMap((b) => [
    ...(b.manifestSource ? [b.manifestSource.etag] : []),
    ...b.artifacts.flatMap((a) => (a.source ? [a.source.etag] : [])),
  ])
}

/** AT-1's combined save on `ws`: rename the workflow and place its 3 nodes. */
async function at1Parts(ws: Workspace, previous: { text: string; etag: string } | null, name = 'Edited Flow') {
  const value = workflowValue(ws)
  return prepareChain(ws, [
    (w) => prepareArtifactSave(w, WF_REF, { ...value, name }),
    (w) => prepareEditorMetaSave(w, WF_REF, AT1_META, previous),
  ])
}

async function rejection(p: Promise<unknown>): Promise<StudioError> {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(StudioError)
    return e as StudioError
  }
  throw new Error('expected a rejection')
}

describe('AT-1: a workflow edit and a layout change in one change', () => {
  it('AT-1: one applyChange with the workflow (loaded etag) and the new layout (ifMatch null)', async () => {
    const { store, ws, wrapped, calls } = await setup()
    const workflow = findArtifact(ws, WF_REF)!
    const loaded = await loadEditorMeta(store, workflow)
    expect(loaded.source).toBeNull()

    const parts = await at1Parts(ws, loaded.source)
    const applied = await applyPrepared(wrapped, parts, 'Edit npqs_visual_sample_draw')

    expect(calls).toHaveLength(1)
    expect(calls[0].summary).toBe('Edit npqs_visual_sample_draw')
    expect(calls[0].writes.map((w) => ({ path: w.path, ifMatch: w.ifMatch }))).toEqual([
      { path: WF, ifMatch: workflow.source!.etag },
      { path: LAYOUT, ifMatch: null },
    ])

    expect(applied.written).toBe(true)
    expect(workflowValue(applied.workspace).name).toBe('Edited Flow')
    const files = store.files()
    expect(findArtifact(applied.workspace, WF_REF)!.source).toEqual({ text: files[WF], etag: await etagOf(files[WF]) })
    expect(etagsOf(applied.workspace)).not.toContain(PENDING_ETAG)

    const layout = applied.layouts.get(WF)
    expect(layout).toEqual({ text: files[LAYOUT], etag: await etagOf(files[LAYOUT]) })
  })
})

describe('AT-2: same bytes as the single-file saves', () => {
  it('AT-2: saveArtifact then saveEditorMeta and prepare + apply leave byte-identical stores', async () => {
    const one = await setup()
    const value = workflowValue(one.ws)
    const ws1 = await saveArtifact(one.store, one.ws, WF_REF, { ...value, name: 'Edited Flow' })
    await saveEditorMeta(one.store, findArtifact(ws1, WF_REF)!, AT1_META, null)

    const two = await setup()
    const parts = await at1Parts(two.ws, null)
    await applyPrepared(two.wrapped, parts, 'Edit npqs_visual_sample_draw')

    expect(Object.keys(one.store.files()).sort()).toEqual(Object.keys(two.store.files()).sort())
    expect(two.store.files()).toEqual(one.store.files())
    expect(two.store.files()[LAYOUT]).toBeDefined()
    expect(two.store.files()[WF]).not.toBe(one.original[WF])
  })
})

describe('AT-3: a no-op part adds no write', () => {
  it('AT-3: an unchanged workflow adds no write; all no-ops skip the store and return the same workspace', async () => {
    const { store, ws, wrapped, calls } = await setup()
    const value = workflowValue(ws)

    const first = await prepareChain(ws, [
      (w) => prepareArtifactSave(w, WF_REF, value),
      (w) => prepareEditorMetaSave(w, WF_REF, AT1_META, null),
    ])
    expect(first[0].writes).toEqual([])
    expect(first[0].workspace).toBe(first[0].base)
    const applied = await applyPrepared(wrapped, first, 'Edit npqs_visual_sample_draw')
    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => w.path)).toEqual([LAYOUT])

    const ws2 = applied.workspace
    const layout = applied.layouts.get(WF)!
    expect(layout.text).toBe(store.files()[LAYOUT])
    const second = await prepareChain(ws2, [
      (w) => prepareArtifactSave(w, WF_REF, workflowValue(ws2)),
      (w) => prepareEditorMetaSave(w, WF_REF, AT1_META, layout),
    ])
    expect(second.every((p) => p.writes.length === 0)).toBe(true)
    const again = await applyPrepared(wrapped, second, 'Edit npqs_visual_sample_draw')

    expect(calls).toHaveLength(1)
    expect(again.written).toBe(false)
    expect(again.revision).toBeNull()
    expect(again.workspace).toBe(ws2)
    expect(again.layouts.get(WF)).toEqual(layout)
  })
})

const NEW_TASK_TEMPLATE = {
  id: 'npqs-new-task',
  type: 'APPLICATION',
  workflow_id: 'npqs-new-task',
  render_config_id: 'npqs-new-task:render',
  read: { roles: ['officer'] },
}
const START_END = (id: string) => ({
  id,
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'end', type: 'END' },
  ],
  edges: [{ id: 'e1', source_id: 'start', target_id: 'end' }],
})
const NEW_RENDER = { id: 'npqs-new-task:render', sections: {} }

const AT4_INPUTS: NewArtifact[] = [
  {
    bundle: 'npqs',
    id: 'npqs-new-task',
    kind: 'task_template',
    path: 'npqs_new_task/task_template.json',
    value: NEW_TASK_TEMPLATE,
  },
  {
    bundle: 'npqs',
    id: 'npqs-new-task',
    kind: 'workflow',
    path: 'npqs_new_task/workflow.json',
    value: START_END('npqs-new-task'),
  },
  {
    bundle: 'npqs',
    id: 'npqs-new-task:render',
    kind: 'generic_template',
    path: 'npqs_new_task/render.json',
    value: NEW_RENDER,
  },
]

function manifestRow(id: string, kind: string, path: string): string {
  return `    {
      "id": "${id}",
      "kind": "${kind}",
      "version": "",
      "path": "${path}"
    }`
}

describe('AT-4: several new artifacts share one manifest write', () => {
  it('AT-4: 3 new files and one manifest write appending 3 rows after the existing 9', async () => {
    const { original, store, ws, wrapped, calls } = await setup()
    const manifestEtag = ws.bundles.find((b) => b.name === 'npqs')!.manifestSource!.etag

    const part = await prepareCreateArtifacts(ws, AT4_INPUTS)
    const applied = await applyPrepared(wrapped, [part], 'Add task npqs-new-task')

    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => ({ path: w.path, ifMatch: w.ifMatch }))).toEqual([
      { path: 'npqs/npqs_new_task/task_template.json', ifMatch: null },
      { path: 'npqs/npqs_new_task/workflow.json', ifMatch: null },
      { path: 'npqs/npqs_new_task/render.json', ifMatch: null },
      { path: MANIFEST, ifMatch: manifestEtag },
    ])

    const after = store.files()
    expect(JSON.parse(after['npqs/npqs_new_task/task_template.json'])).toEqual(NEW_TASK_TEMPLATE)
    expect(JSON.parse(after['npqs/npqs_new_task/workflow.json'])).toEqual(START_END('npqs-new-task'))
    expect(JSON.parse(after['npqs/npqs_new_task/render.json'])).toEqual(NEW_RENDER)

    // Existing rows byte-identical; 3 new rows after them, each broken over lines like the existing ones.
    const oldTail = '    }\n  ]\n}\n'
    expect(original[MANIFEST].endsWith(oldTail)).toBe(true)
    const newTail = `    },
${manifestRow('npqs-new-task', 'task_template', 'npqs_new_task/task_template.json')},
${manifestRow('npqs-new-task', 'workflow', 'npqs_new_task/workflow.json')},
${manifestRow('npqs-new-task:render', 'generic_template', 'npqs_new_task/render.json')}
  ]
}
`
    expect(after[MANIFEST]).toBe(original[MANIFEST].slice(0, -oldTail.length) + newTail)
    const rows = (JSON.parse(after[MANIFEST]) as { artifacts: unknown[] }).artifacts
    expect(rows).toHaveLength(12)

    for (const ws2 of [applied.workspace, await openWorkspace(store)]) {
      for (const input of AT4_INPUTS) {
        const a = findArtifact(ws2, input)
        expect(a, `${input.kind} ${input.id}`).toBeDefined()
        expect(a!.path).toBe(`npqs/${input.path}`)
        expect(a!.loadError).toBeNull()
      }
      expect(ws2.bundles[0].artifacts).toHaveLength(12)
      expect(ws2.bundles[0].manifestError).toBeNull()
    }
    expect(etagsOf(applied.workspace)).not.toContain(PENDING_ETAG)
  })
})

describe('AT-5: a layout for a workflow created in the same change', () => {
  it('AT-5: create + layout prepared on its workspace apply as one change of 3 writes', async () => {
    const { store, ws, wrapped, calls } = await setup()
    const ref: ArtifactRef = { bundle: 'npqs', kind: 'workflow', id: 'npqs-new-flow', version: '' }
    const meta = positions([
      ['start', 0, 0],
      ['end', 300, 0],
    ])

    const parts = await prepareChain(ws, [
      (w) =>
        prepareCreateArtifacts(w, [
          {
            bundle: 'npqs',
            id: 'npqs-new-flow',
            kind: 'workflow',
            path: 'npqs_new_flow/workflow.json',
            value: START_END('npqs-new-flow'),
          },
        ]),
      (w) => prepareEditorMetaSave(w, ref, meta, null),
    ])
    const applied = await applyPrepared(wrapped, parts, 'Add workflow npqs-new-flow')

    const layoutPath = 'npqs/npqs_new_flow/.layout/workflow.layout'
    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => w.path).sort()).toEqual(
      ['npqs/npqs_new_flow/workflow.json', layoutPath, MANIFEST].sort(),
    )
    expect(calls[0].writes.find((w) => w.path === layoutPath)!.ifMatch).toBeNull()

    const expected =
      JSON.stringify(
        {
          schema: 'workflow-studio/layout@1',
          nodes: [
            { id: 'end', x: 300, y: 0 },
            { id: 'start', x: 0, y: 0 },
          ],
        },
        null,
        2,
      ) + '\n'
    expect(store.files()[layoutPath]).toBe(expected)
    expect(applied.layouts.get('npqs/npqs_new_flow/workflow.json')).toEqual({
      text: expected,
      etag: await etagOf(expected),
    })
    expect(findArtifact(applied.workspace, ref)?.loadError).toBeNull()
  })
})

describe('AT-6: the single-file functions still behave as in #1', () => {
  // The cases themselves run, unchanged, as part of the suite in the files below; this guards that they are still there.
  const cases: [string, string[]][] = [
    ['save.acceptance.test.ts', ['AT-4:', 'AT-5:', 'AT-7:', 'AT-N3:', 'AT-N4:']],
    ['layout.acceptance.test.ts', ['AT-9:', 'AT-12:']],
  ]
  for (const [file, ids] of cases) {
    it(`AT-6: ${file} still holds #1's ${ids.join(' ')} cases`, () => {
      const text = readFileSync(join(import.meta.dirname, file), 'utf8')
      for (const id of ids) expect(text, `${file} ${id}`).toContain(`it('${id}`)
    })
  }
})

describe('AT-N1: a conflict on any part writes nothing', () => {
  it('AT-N1: an outside change to workflow.json refuses the whole change; no layout file; caller workspace unchanged', async () => {
    const { original, store, ws, wrapped } = await setup()
    const parts = await at1Parts(ws, null)
    const outside = original[WF].replace('"NPQS Draw Sample (Visual Inspection)"', '"Changed elsewhere"')
    store.setFile(WF, outside)
    const snapshot = structuredClone(ws)

    const e = await rejection(applyPrepared(wrapped, parts, 'Edit npqs_visual_sample_draw'))
    expect(e.code).toBe('conflict')
    expect(e.path).toBe(WF)
    expect(e.message).toContain('workflow.json')

    expect(store.files()[LAYOUT]).toBeUndefined()
    expect(store.files()[WF]).toBe(outside)
    expect(store.changes()).toHaveLength(0)
    expect(ws).toEqual(snapshot)
    expect(workflowValue(ws).name).toBe('NPQS Draw Sample (Visual Inspection)')
  })
})

describe('AT-N2: two parts writing the same path are refused before the store', () => {
  const createInput = (n: number): NewArtifact => ({
    bundle: 'npqs',
    id: `npqs-extra-${n}`,
    kind: 'workflow',
    path: `npqs_extra_${n}/workflow.json`,
    value: START_END(`npqs-extra-${n}`),
  })

  async function expectRepeated(
    parts: Parameters<typeof applyPrepared>[1],
    path: string,
    s: Awaited<ReturnType<typeof setup>>,
  ) {
    const e = await rejection(applyPrepared(s.wrapped, parts, 'Two parts'))
    expect(e.code).toBe('repeated_path')
    expect(e.path).toBe(path)
    expect(e.message).toContain(path)
    expect(s.calls).toHaveLength(0)
    expect(s.store.files()).toEqual(s.original)
  }

  it('AT-N2: two create parts for bundle npqs, prepared separately, both write npqs/manifest.json', async () => {
    const s = await setup()
    const a = await prepareCreateArtifacts(s.ws, [createInput(1)])
    const b = await prepareCreateArtifacts(s.ws, [createInput(2)])
    await expectRepeated([a, b], MANIFEST, s)
  })

  it('AT-N2: two create parts for bundle npqs, chained, both write npqs/manifest.json', async () => {
    const s = await setup()
    const parts = await prepareChain(s.ws, [
      (w) => prepareCreateArtifacts(w, [createInput(1)]),
      (w) => prepareCreateArtifacts(w, [createInput(2)]),
    ])
    expect(parts[1].writes.find((w) => w.path === MANIFEST)!.ifMatch).toBe(PENDING_ETAG)
    await expectRepeated(parts, MANIFEST, s)
  })

  it('AT-N2: two saves of the same workflow, prepared separately', async () => {
    const s = await setup()
    const value = workflowValue(s.ws)
    const a = await prepareArtifactSave(s.ws, WF_REF, { ...value, name: 'One' })
    const b = await prepareArtifactSave(s.ws, WF_REF, { ...value, name: 'Two' })
    await expectRepeated([a, b], WF, s)
  })

  it('AT-N2: two saves of the same workflow, chained (the second write carries the pending etag)', async () => {
    const s = await setup()
    const value = workflowValue(s.ws)
    const parts = await prepareChain(s.ws, [
      (w) => prepareArtifactSave(w, WF_REF, { ...value, name: 'One' }),
      (w) => prepareArtifactSave(w, WF_REF, { ...workflowValue(w), name: 'Two' }),
    ])
    expect(parts[1].writes).toEqual([expect.objectContaining({ path: WF, ifMatch: PENDING_ETAG })])
    await expectRepeated(parts, WF, s)
  })
})

describe('AT-N3: a batch with a duplicate inside it is refused whole', () => {
  it('AT-N3: two workflows with id npqs-dup in one batch', async () => {
    const { original, store, ws, calls } = await setup()
    const attempt = prepareCreateArtifacts(ws, [
      {
        bundle: 'npqs',
        id: 'npqs-dup',
        kind: 'workflow',
        path: 'npqs_dup_a/workflow.json',
        value: START_END('npqs-dup'),
      },
      {
        bundle: 'npqs',
        id: 'npqs-dup',
        kind: 'workflow',
        path: 'npqs_dup_b/workflow.json',
        value: START_END('npqs-dup'),
      },
    ])
    const e = await rejection(attempt)
    expect(e.code).toBe('duplicate_artifact')
    expect(e.message).toContain('npqs-dup')
    expect(calls).toHaveLength(0)
    expect(store.files()).toEqual(original)
  })

  it('AT-N3: a new workflow with the existing id npqs_visual_sample_draw in a batch', async () => {
    const { original, store, ws, calls } = await setup()
    const attempt = prepareCreateArtifacts(ws, [
      { bundle: 'npqs', id: 'npqs-ok', kind: 'workflow', path: 'npqs_ok/workflow.json', value: START_END('npqs-ok') },
      {
        bundle: 'npqs',
        id: 'npqs_visual_sample_draw',
        kind: 'workflow',
        path: 'npqs_dup/workflow.json',
        value: START_END('npqs_visual_sample_draw'),
      },
    ])
    const e = await rejection(attempt)
    expect(e.code).toBe('duplicate_artifact')
    expect(e.message).toContain('npqs_visual_sample_draw')
    expect(calls).toHaveLength(0)
    expect(store.files()).toEqual(original)
  })
})

describe('AT-N4: preparing never touches the store', () => {
  it('AT-N4: an artifact save, a layout save and a create batch prepare while read and applyChange throw', async () => {
    const inner = createMemoryStore(fixtureFiles())
    let armed = false
    let touched = 0
    const guard = <T>(fn: () => Promise<T>): Promise<T> => {
      if (armed) {
        touched++
        throw new Error('the store was touched while preparing')
      }
      return fn()
    }
    const store: WorkspaceStore = {
      listBundles: () => guard(() => inner.listBundles()),
      read: (paths) => guard(() => inner.read(paths)),
      applyChange: (change) => guard(() => inner.applyChange(change)),
    }
    const ws = await openWorkspace(store)
    const loaded = await loadEditorMeta(store, findArtifact(ws, WF_REF)!)
    armed = true
    expect(() => store.read([WF])).toThrow()
    touched = 0

    const save = await prepareArtifactSave(ws, WF_REF, { ...workflowValue(ws), name: 'Edited Flow' })
    const layout = prepareEditorMetaSave(ws, WF_REF, AT1_META, loaded.source)
    const create = await prepareCreateArtifacts(ws, AT4_INPUTS)

    expect(save.kind).toBe('artifact_save')
    expect(save.writes.map((w) => w.path)).toEqual([WF])
    expect(layout.kind).toBe('layout_save')
    expect(layout.writes.map((w) => w.path)).toEqual([LAYOUT])
    expect(create.kind).toBe('create')
    expect(create.writes).toHaveLength(4)
    expect(touched).toBe(0)
    expect(inner.changes()).toHaveLength(0)
  })
})
