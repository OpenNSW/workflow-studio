// @vitest-environment node
// Acceptance tests for #14 beyond tests.md: the cases design.md ("Tests beside the code", change.test.ts) adds for
// the prepare and apply steps. Unit layer, over createMemoryStore.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there).
import { describe, expect, it } from 'vitest'
import { createMemoryStore, etagOf, type MemoryStore } from '@/domain/memoryStore'
import {
  createArtifact,
  findArtifact,
  openWorkspace,
  prepareArtifactSave,
  prepareCreateArtifacts,
  saveArtifact,
  type NewArtifact,
  type Workspace,
} from '@/domain/workspace'
import { prepareEditorMetaSave, saveEditorMeta, type WorkflowEditorMeta } from '@/domain/editorMeta'
import { applyPrepared, prepareChain, PENDING_ETAG, type PreparedPart } from '@/domain/change'
import { StudioError, type Change, type WorkspaceStore } from '@/domain/storage'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { fixtureFiles, MANIFEST, WF } from '@/test/acceptance/fixtureFiles'

const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'
const TASK_TEMPLATE = 'npqs/npqs_visual_sample_draw/task_template.json'
const RENDER = 'npqs/npqs_visual_sample_draw/render.json'
const WF_REF: ArtifactRef = { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw', version: '' }
const TT_REF: ArtifactRef = {
  bundle: 'npqs',
  kind: 'task_template',
  id: 'npqs-visual-sample-draw--review',
  version: '',
}
const RENDER_REF: ArtifactRef = {
  bundle: 'npqs',
  kind: 'generic_template',
  id: 'npqs-visual-sample-draw--review:render',
  version: '',
}

function recording(store: MemoryStore): { wrapped: WorkspaceStore; calls: Change[] } {
  const calls: Change[] = []
  return {
    calls,
    wrapped: {
      listBundles: () => store.listBundles(),
      read: (paths) => store.read(paths),
      applyChange: (change) => {
        calls.push(structuredClone(change))
        return store.applyChange(change)
      },
    },
  }
}

async function setup(files: Record<string, string> = fixtureFiles()) {
  const store = createMemoryStore(files)
  const ws = await openWorkspace(store)
  return { original: files, store, ws, ...recording(store) }
}

function valueOf(ws: Workspace, ref: ArtifactRef): Record<string, unknown> {
  const a = findArtifact(ws, ref)
  expect(a, ref.id).toBeDefined()
  return (a!.model as { value: Record<string, unknown> }).value
}

const META: WorkflowEditorMeta = {
  nodes: new Map([
    ['start', { x: 10, y: 20 }],
    ['review_application', { x: 200, y: 20 }],
    ['end', { x: 400, y: 20 }],
  ]),
}

const rename = (ref: ArtifactRef, name: string) => (w: Workspace) =>
  prepareArtifactSave(w, ref, { ...valueOf(w, ref), name })

async function rejection(p: Promise<unknown>): Promise<StudioError> {
  try {
    await p
  } catch (e) {
    expect(e).toBeInstanceOf(StudioError)
    return e as StudioError
  }
  throw new Error('expected a rejection')
}

function startEnd(id: string) {
  return {
    id,
    nodes: [
      { id: 'start', type: 'START' },
      { id: 'end', type: 'END' },
    ],
    edges: [{ id: 'e1', source_id: 'start', target_id: 'end' }],
  }
}

function newWorkflow(bundle: string, id: string, path: string): NewArtifact {
  return { bundle, id, kind: 'workflow', path, value: startEnd(id) }
}

describe('prepared parts', () => {
  it('D-1: PENDING_ETAG is "pending"; a written source carries it; a no-op part is its base with no writes', async () => {
    const { ws, calls } = await setup()
    expect(PENDING_ETAG).toBe('pending')

    const part = await rename(WF_REF, 'Edited')(ws)
    expect(part.kind).toBe('artifact_save')
    expect(part.ref).toEqual(WF_REF)
    expect(part.base).toBe(ws)
    expect(part.summary).toBe('Update workflow npqs_visual_sample_draw')
    expect(findArtifact(part.workspace, WF_REF)!.source).toEqual({ text: part.writes[0].text, etag: PENDING_ETAG })
    expect(valueOf(part.workspace, WF_REF).name).toBe('Edited')
    // The base is not mutated.
    expect(findArtifact(ws, WF_REF)!.source!.etag).not.toBe(PENDING_ETAG)

    const noop = await prepareArtifactSave(ws, WF_REF, valueOf(ws, WF_REF))
    expect(noop.writes).toEqual([])
    expect(noop.workspace).toBe(ws)
    expect(calls).toHaveLength(0)
  })

  it('D-2: prepareChain runs each step on the previous step’s workspace, in order', async () => {
    const { ws } = await setup()
    const seen: Workspace[] = []
    const parts = await prepareChain(ws, [
      (w) => {
        seen.push(w)
        return rename(WF_REF, 'A')(w)
      },
      (w) => {
        seen.push(w)
        return prepareEditorMetaSave(w, WF_REF, META, null)
      },
      (w) => {
        seen.push(w)
        return rename(TT_REF, 'B')(w)
      },
    ])
    expect(parts.map((p) => p.kind)).toEqual(['artifact_save', 'layout_save', 'artifact_save'])
    expect(seen[0]).toBe(ws)
    expect(seen[1]).toBe(parts[0].workspace)
    expect(seen[2]).toBe(parts[1].workspace)
    expect(parts[1].base).toBe(parts[0].workspace)
  })

  it('D-3: a layout part keeps the positions of nodes an earlier part adds to the workflow', async () => {
    const { store, ws, wrapped } = await setup()
    const value = valueOf(ws, WF_REF)
    const nodes = value.nodes as unknown[]
    const meta: WorkflowEditorMeta = {
      nodes: new Map([...META.nodes, ['extra', { x: 600, y: 20 }]]),
    }
    const parts = await prepareChain(ws, [
      (w) => prepareArtifactSave(w, WF_REF, { ...value, nodes: [...nodes, { id: 'extra', type: 'END' }] }),
      (w) => prepareEditorMetaSave(w, WF_REF, meta, null),
    ])
    await applyPrepared(wrapped, parts, 'Add node extra')
    const layout = JSON.parse(store.files()[LAYOUT]) as { nodes: { id: string }[] }
    expect(layout.nodes.map((n) => n.id)).toEqual(['end', 'extra', 'review_application', 'start'])
  })

  it('D-4: prepareEditorMetaSave refuses an unknown workflow, an invalid previous layout, and is a no-op on equal text', async () => {
    const { ws } = await setup()
    const ghost: ArtifactRef = { ...WF_REF, id: 'ghost' }
    expect(() => prepareEditorMetaSave(ws, ghost, META, null)).toThrow(
      expect.objectContaining({ code: 'unknown_artifact' }),
    )

    const invalid = { text: 'not a layout', etag: '"x"' }
    expect(() => prepareEditorMetaSave(ws, WF_REF, META, invalid)).toThrow(
      expect.objectContaining({ code: 'invalid_layout' }),
    )
    const over = prepareEditorMetaSave(ws, WF_REF, META, invalid, { overwriteInvalid: true })
    expect(over.writes).toEqual([{ path: LAYOUT, text: over.text, ifMatch: '"x"' }])
    expect(over.layoutPath).toBe(LAYOUT)
    expect(over.workflowPath).toBe(WF)
    expect(over.previous).toEqual(invalid)
    expect(over.summary).toBe('Update layout of workflow npqs_visual_sample_draw')

    const first = prepareEditorMetaSave(ws, WF_REF, META, null)
    const same = prepareEditorMetaSave(ws, WF_REF, META, { text: first.text, etag: '"y"' })
    expect(same.writes).toEqual([])
    expect(same.workspace).toBe(ws)
  })
})

describe('prepareCreateArtifacts', () => {
  it('D-5: one manifest write per bundle, after the new files in input order', async () => {
    const files = { ...fixtureFiles(), 'other/manifest.json': '{ "artifacts": [] }\n' }
    const { store, ws, wrapped, calls } = await setup(files)
    const part = await prepareCreateArtifacts(ws, [
      newWorkflow('npqs', 'npqs-a', 'a/workflow.json'),
      newWorkflow('other', 'other-b', 'b/workflow.json'),
      newWorkflow('npqs', 'npqs-c', 'c/workflow.json'),
    ])
    expect(part.kind).toBe('create')
    expect(part.refs.map((r) => r.id)).toEqual(['npqs-a', 'other-b', 'npqs-c'])
    expect(part.writes.map((w) => w.path)).toEqual([
      'npqs/a/workflow.json',
      'other/b/workflow.json',
      'npqs/c/workflow.json',
      MANIFEST,
      'other/manifest.json',
    ])
    await applyPrepared(wrapped, [part], 'Add three workflows')
    expect(calls).toHaveLength(1)
    const rows = (p: string) =>
      (JSON.parse(store.files()[p]) as { artifacts: { id: string }[] }).artifacts.map((r) => r.id)
    expect(rows(MANIFEST).slice(-2)).toEqual(['npqs-a', 'npqs-c'])
    expect(rows('other/manifest.json')).toEqual(['other-b'])
  })

  it('D-6: a path repeated within the batch is refused with exists; an empty batch is a no-op part', async () => {
    const { ws, calls } = await setup()
    const e = await rejection(
      prepareCreateArtifacts(ws, [
        newWorkflow('npqs', 'npqs-a', 'same/workflow.json'),
        newWorkflow('npqs', 'npqs-b', 'same/workflow.json'),
      ]),
    )
    expect(e.code).toBe('exists')
    expect(e.message).toContain('npqs/same/workflow.json')

    const listed = await rejection(
      prepareCreateArtifacts(ws, [newWorkflow('npqs', 'npqs-a', 'npqs_visual_sample_draw/workflow.json')]),
    )
    expect(listed.code).toBe('exists')

    const empty = await prepareCreateArtifacts(ws, [])
    expect(empty.writes).toEqual([])
    expect(empty.workspace).toBe(ws)
    expect(calls).toHaveLength(0)
  })
})

describe('applyPrepared checks', () => {
  it('D-7: the tail of a chain is refused with unsettled_workspace', async () => {
    const { ws, wrapped, calls, store, original } = await setup()
    const [, layout] = await prepareChain(ws, [
      rename(WF_REF, 'A'),
      (w) => prepareEditorMetaSave(w, WF_REF, META, null),
    ])
    const e = await rejection(applyPrepared(wrapped, [layout], 'Tail only'))
    expect(e.code).toBe('unsettled_workspace')
    expect(calls).toHaveLength(0)
    expect(store.files()).toEqual(original)
  })

  it('D-8: saveArtifact on a prepared workspace is refused with unsettled_workspace', async () => {
    const { ws, wrapped, calls } = await setup()
    const part = await rename(WF_REF, 'A')(ws)
    const e = await rejection(
      saveArtifact(wrapped, part.workspace, TT_REF, { ...valueOf(ws, TT_REF), claimable: false }),
    )
    expect(e.code).toBe('unsettled_workspace')
    expect(calls).toHaveLength(0)
  })

  it('D-9: parts prepared from one workspace are refused with unchained_parts', async () => {
    const { ws, wrapped, calls } = await setup()
    const a = await rename(WF_REF, 'A')(ws)
    const l = prepareEditorMetaSave(ws, WF_REF, META, null)
    const e = await rejection(applyPrepared(wrapped, [a, l], 'Unchained'))
    expect(e.code).toBe('unchained_parts')
    expect(calls).toHaveLength(0)
  })

  it('D-10: a dropped middle part is refused with unchained_parts', async () => {
    const { ws, wrapped, calls } = await setup()
    const [a, , c] = await prepareChain(ws, [rename(WF_REF, 'A'), rename(TT_REF, 'B'), rename(RENDER_REF, 'C')])
    expect(c.writes.map((w) => w.path)).toEqual([RENDER])
    const e = await rejection(applyPrepared(wrapped, [a, c], 'Dropped b'))
    expect(e.code).toBe('unchained_parts')
    expect(calls).toHaveLength(0)
  })

  it('D-11: a part chained on a re-prepared sibling is refused with unchained_parts', async () => {
    const { ws, wrapped, calls } = await setup()
    const a = await rename(WF_REF, 'A')(ws)
    const a2 = await rename(WF_REF, 'Other')(ws)
    const x = prepareEditorMetaSave(a2.workspace, WF_REF, META, null)
    const e = await rejection(applyPrepared(wrapped, [a, x], 'Sibling'))
    expect(e.code).toBe('unchained_parts')
    expect(calls).toHaveLength(0)
  })

  it('D-12: a structuredClone of an intermediate workspace still chains', async () => {
    const { store, ws, wrapped, calls } = await setup()
    const a = await rename(WF_REF, 'A')(ws)
    const b = await rename(TT_REF, 'B')(structuredClone(a.workspace))
    const applied = await applyPrepared(wrapped, [a, b], 'Two saves')
    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => w.path)).toEqual([WF, TASK_TEMPLATE])
    expect(valueOf(applied.workspace, WF_REF).name).toBe('A')
    expect(findArtifact(applied.workspace, TT_REF)!.source!.etag).toBe(await etagOf(store.files()[TASK_TEMPLATE]))
  })

  it('D-13: a prefix of a chain applies', async () => {
    const { ws, wrapped, calls } = await setup()
    const [a, b] = await prepareChain(ws, [rename(WF_REF, 'A'), rename(TT_REF, 'B'), rename(RENDER_REF, 'C')])
    await applyPrepared(wrapped, [a, b], 'Prefix')
    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => w.path)).toEqual([WF, TASK_TEMPLATE])
  })

  it('D-14: no parts, an empty summary or a multi-line summary is invalid_value, before the store', async () => {
    const { ws, wrapped, calls } = await setup()
    const a = await rename(WF_REF, 'A')(ws)
    for (const [parts, summary] of [
      [[], 'Nothing'],
      [[a], ''],
      [[a], 'line one\nline two'],
    ] as [PreparedPart[], string][]) {
      const e = await rejection(applyPrepared(wrapped, parts, summary))
      expect(e.code).toBe('invalid_value')
    }
    expect(calls).toHaveLength(0)
  })

  it('D-15: a store that omits a written path is io; the caller’s workspace is unchanged', async () => {
    const { ws, store } = await setup()
    const omitting: WorkspaceStore = {
      listBundles: () => store.listBundles(),
      read: (paths) => store.read(paths),
      applyChange: async (change) => {
        const result = await store.applyChange(change)
        return { ...result, files: result.files.filter((f) => f.path !== LAYOUT) }
      },
    }
    const snapshot = structuredClone(ws)
    const parts = await prepareChain(ws, [rename(WF_REF, 'A'), (w) => prepareEditorMetaSave(w, WF_REF, META, null)])
    const e = await rejection(applyPrepared(omitting, parts, 'Omitted'))
    expect(e.code).toBe('io')
    expect(e.path).toBe(LAYOUT)
    expect(ws).toEqual(snapshot)
  })
})

describe('settling', () => {
  it('D-16: two manifest rows naming one file: the saved row takes the new etag, the other keeps its own', async () => {
    const manifest = `{
  "artifacts": [
    { "id": "x", "kind": "generic_template", "version": "", "path": "f.json" },
    { "id": "y", "kind": "generic_template", "version": "", "path": "f.json" }
  ]
}
`
    const text = '{ "title": "A" }\n'
    const { store, ws, wrapped } = await setup({ 'b/manifest.json': manifest, 'b/f.json': text })
    const x: ArtifactRef = { bundle: 'b', kind: 'generic_template', id: 'x', version: '' }
    const y: ArtifactRef = { ...x, id: 'y' }
    const oldEtag = await etagOf(text)
    expect(findArtifact(ws, y)!.source!.etag).toBe(oldEtag)

    const part = await prepareArtifactSave(ws, x, { title: 'B' })
    expect(findArtifact(part.workspace, x)!.source!.etag).toBe(PENDING_ETAG)
    expect(findArtifact(part.workspace, y)!.source!.etag).toBe(oldEtag)

    const applied = await applyPrepared(wrapped, [part], 'Update x')
    expect(findArtifact(applied.workspace, x)!.source!.etag).toBe(await etagOf(store.files()['b/f.json']))
    expect(findArtifact(applied.workspace, y)!.source!.etag).toBe(oldEtag)
  })
})

describe('single-file functions on prepare + apply', () => {
  it('D-17: saveArtifact, createArtifact and saveEditorMeta keep their summaries; a no-op saveArtifact returns ws itself', async () => {
    const { store, ws } = await setup()
    expect(await saveArtifact(store, ws, WF_REF, valueOf(ws, WF_REF))).toBe(ws)
    expect(store.changes()).toHaveLength(0)

    const ws1 = await saveArtifact(store, ws, WF_REF, { ...valueOf(ws, WF_REF), name: 'A' })
    const ws2 = await createArtifact(store, ws1, newWorkflow('npqs', 'npqs-new-flow', 'npqs_new_flow/workflow.json'))
    await saveEditorMeta(store, findArtifact(ws2, WF_REF)!, META, null)
    expect(store.changes().map((c) => c.summary)).toEqual([
      'Update workflow npqs_visual_sample_draw',
      'Add workflow npqs-new-flow',
      'Update layout of workflow npqs_visual_sample_draw',
    ])
    for (const w of [ws1, ws2]) {
      for (const b of w.bundles) {
        expect(b.manifestSource?.etag).not.toBe(PENDING_ETAG)
        for (const a of b.artifacts) expect(a.source?.etag, a.path).not.toBe(PENDING_ETAG)
      }
    }
  })
})
