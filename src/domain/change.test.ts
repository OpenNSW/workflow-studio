// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { PENDING_ETAG, applyPrepared, oneLine, prepareChain } from '@/domain/change'
import { prepareEditorMetaSave } from '@/domain/editorMeta'
import { createMemoryStore, etagOf } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import { spyStore } from '@/test/acceptance/spyStore'
import { findArtifact, openWorkspace, prepareArtifactSave, prepareCreateArtifacts } from '@/domain/workspace'

const MANIFEST = JSON.stringify({
  artifacts: [
    { id: 'flow', kind: 'workflow', version: '', path: 'flow/workflow.json' },
    { id: 'page', kind: 'html_template', version: '', path: 'flow/page.gohtml' },
  ],
})
const WORKFLOW = JSON.stringify({ id: 'flow', name: 'Flow', nodes: [{ id: 'a', type: 'START' }], edges: [] })
const BASE = { 'b/manifest.json': MANIFEST, 'b/flow/workflow.json': WORKFLOW, 'b/flow/page.gohtml': '<p/>' }
const FLOW: ArtifactRef = { bundle: 'b', kind: 'workflow', id: 'flow', version: '' }
const PAGE: ArtifactRef = { bundle: 'b', kind: 'html_template', id: 'page', version: '' }
const LAYOUT = 'b/flow/.layout/workflow.layout'

async function setup() {
  const store = createMemoryStore(BASE)
  const { store: wrapped, calls } = spyStore(store)
  return { store, wrapped, calls, ws: await openWorkspace(store) }
}

const rename = (name: string) => (w: Awaited<ReturnType<typeof openWorkspace>>) =>
  prepareArtifactSave(w, FLOW, { id: 'flow', name, nodes: [{ id: 'a', type: 'START' }], edges: [] })

async function rejection(p: Promise<unknown>): Promise<StudioError> {
  try {
    await p
  } catch (e) {
    if (e instanceof StudioError) return e
    throw e
  }
  throw new Error('expected a StudioError')
}

describe('prepareChain', () => {
  it('runs each step on the previous step workspace', async () => {
    const { ws } = await setup()
    const seen: unknown[] = []
    const parts = await prepareChain(ws, [
      rename('A'),
      (w) => {
        seen.push(w)
        return prepareEditorMetaSave(w, FLOW, { nodes: new Map() }, null)
      },
    ])
    expect(parts).toHaveLength(2)
    expect(parts[0].base).toBe(ws)
    expect(seen[0]).toBe(parts[0].workspace)
    expect(parts[0].workspace).not.toBe(ws)
  })

  it('returns no parts for no steps', async () => {
    const { ws } = await setup()
    expect(await prepareChain(ws, [])).toEqual([])
  })
})

describe('applyPrepared', () => {
  it('applies a workflow and its layout in one change and settles the etags', async () => {
    const { ws, wrapped, calls, store } = await setup()
    const parts = await prepareChain(ws, [
      rename('A'),
      (w) => prepareEditorMetaSave(w, FLOW, { nodes: new Map([['a', { x: 1, y: 2 }]]) }, null),
    ])
    expect(findArtifact(parts[0].workspace, FLOW)?.source?.etag).toBe(PENDING_ETAG)
    const applied = await applyPrepared(wrapped, parts, 'Edit flow')
    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => w.path)).toEqual(['b/flow/workflow.json', LAYOUT])
    expect(calls[0].writes[0].ifMatch).toBe(await etagOf(WORKFLOW))
    expect(calls[0].writes[1].ifMatch).toBeNull()
    expect(applied.written).toBe(true)
    const saved = findArtifact(applied.workspace, FLOW)?.source
    expect(saved?.etag).toBe(await etagOf(store.files()['b/flow/workflow.json']))
    expect(applied.layouts.get('b/flow/workflow.json')).toEqual({
      text: store.files()[LAYOUT],
      etag: await etagOf(store.files()[LAYOUT]),
    })
  })

  it('makes no store call when every part is a no-op, and returns the last workspace and the previous layout', async () => {
    const { ws, wrapped, calls } = await setup()
    const first = prepareEditorMetaSave(ws, FLOW, { nodes: new Map() }, null)
    const store = createMemoryStore({ ...BASE, [LAYOUT]: first.text })
    const previous = { text: first.text, etag: await etagOf(first.text) }
    const noop = await prepareArtifactSave(ws, FLOW, JSON.parse(WORKFLOW))
    const layout = prepareEditorMetaSave(ws, FLOW, { nodes: new Map() }, previous)
    const applied = await applyPrepared(wrapped, [noop, layout], 'Nothing')
    expect(calls).toHaveLength(0)
    expect(store.changes()).toHaveLength(0)
    expect(applied).toMatchObject({ written: false, revision: null })
    expect(applied.workspace).toBe(layout.workspace)
    expect(applied.layouts.get('b/flow/workflow.json')).toBe(previous)
  })

  it('refuses no parts and a bad summary before the store', async () => {
    const { ws, wrapped, calls } = await setup()
    const part = await rename('A')(ws)
    for (const [parts, summary] of [
      [[], 'x'],
      [[part], ''],
      [[part], '  '],
      [[part], 'a\nb'],
    ] as const) {
      expect((await rejection(applyPrepared(wrapped, parts, summary))).code).toBe('invalid_value')
    }
    expect(calls).toHaveLength(0)
  })

  it('refuses a path written twice, chained or not, naming it', async () => {
    const { ws, wrapped, calls } = await setup()
    const parts = await prepareChain(ws, [rename('A'), rename('B')])
    const e = await rejection(applyPrepared(wrapped, parts, 'Twice'))
    expect(e.code).toBe('repeated_path')
    expect(e.path).toBe('b/flow/workflow.json')
    expect(calls).toHaveLength(0)
  })

  it('refuses the tail of a chain with unsettled_workspace', async () => {
    const { ws, wrapped, calls } = await setup()
    const parts = await prepareChain(ws, [
      rename('A'),
      (w) => prepareEditorMetaSave(w, FLOW, { nodes: new Map() }, null),
    ])
    expect((await rejection(applyPrepared(wrapped, [parts[1]], 'Tail'))).code).toBe('unsettled_workspace')
    expect(calls).toHaveLength(0)
  })

  it('refuses parts prepared on one workspace, a dropped middle part and a re-prepared sibling', async () => {
    const { ws, wrapped, calls } = await setup()
    const a = await rename('A')(ws)
    const l = prepareEditorMetaSave(ws, FLOW, { nodes: new Map() }, null)
    expect((await rejection(applyPrepared(wrapped, [a, l], 'x'))).code).toBe('unchained_parts')

    const [p1, p2, p3] = await prepareChain(ws, [
      rename('A'),
      (w) => prepareArtifactSave(w, PAGE, '<p>2</p>'),
      (w) => prepareCreateArtifacts(w, []),
    ])
    expect((await rejection(applyPrepared(wrapped, [p1, p3], 'x'))).code).toBe('unchained_parts')
    expect(p2.writes).toHaveLength(1)

    const other = await rename('Z')(ws)
    const onSibling = await prepareArtifactSave(other.workspace, PAGE, '<p>3</p>')
    expect((await rejection(applyPrepared(wrapped, [a, onSibling], 'x'))).code).toBe('unchained_parts')
    expect(calls).toHaveLength(0)
  })

  it('chains through a structuredClone of an intermediate workspace', async () => {
    const { ws, wrapped, calls } = await setup()
    const a = await rename('A')(ws)
    const b = await prepareArtifactSave(structuredClone(a.workspace), PAGE, '<p>2</p>')
    await applyPrepared(wrapped, [a, b], 'Both')
    expect(calls).toHaveLength(1)
  })

  it('is io when the store omits a written path', async () => {
    const { ws } = await setup()
    const part = await rename('A')(ws)
    const { store } = spyStore(createMemoryStore(BASE), {
      applyChange: () => Promise.resolve({ files: [], revision: null }),
    })
    expect((await rejection(applyPrepared(store, [part], 'x'))).code).toBe('io')
    expect(findArtifact(ws, FLOW)?.source?.etag).not.toBe(PENDING_ETAG)
  })

  it('settles only the pending row when two rows name one file', async () => {
    const files = {
      ...BASE,
      'b/manifest.json': JSON.stringify({
        artifacts: [
          { id: 'x', kind: 'html_template', version: '', path: 'f.gohtml' },
          { id: 'y', kind: 'html_template', version: '2', path: 'f.gohtml' },
        ],
      }),
      'b/f.gohtml': '<p/>',
    }
    const store = createMemoryStore(files)
    const ws = await openWorkspace(store)
    const x: ArtifactRef = { bundle: 'b', kind: 'html_template', id: 'x', version: '' }
    const y: ArtifactRef = { ...x, id: 'y', version: '2' }
    const part = await prepareArtifactSave(ws, x, '<p>new</p>')
    const applied = await applyPrepared(store, [part], 'Update x')
    expect(findArtifact(applied.workspace, x)?.source?.etag).toBe(await etagOf('<p>new</p>'))
    expect(findArtifact(applied.workspace, y)?.source?.etag).toBe(findArtifact(ws, y)?.source?.etag)
  })
})

describe('oneLine', () => {
  it('replaces line breaks and the space around them with one space', () => {
    expect(oneLine('a\nb')).toBe('a b')
    expect(oneLine('a \r\n\n b')).toBe('a b')
    expect(oneLine('a\u2028b')).toBe('a b')
  })

  it('leaves a single line as it is', () => {
    expect(oneLine('Update x y')).toBe('Update x y')
  })
})

describe('chain errors', () => {
  it('name the last part, not a part that does not exist, when the end of the chain is unchained', async () => {
    const { ws, wrapped } = await setup()
    const a = await rename('A')(ws)
    const l = prepareEditorMetaSave(ws, FLOW, { nodes: new Map() }, null)
    const e = await rejection(applyPrepared(wrapped, [a, l], 'x'))
    expect(e.message).not.toContain('part 3')
    expect(e.message).toContain('part 2')
  })

  it('name the part by its position for a link inside the chain', async () => {
    const { ws, wrapped } = await setup()
    const a = await rename('A')(ws)
    const b = await prepareArtifactSave(ws, PAGE, '<p>2</p>')
    const e = await rejection(applyPrepared(wrapped, [a, b], 'x'))
    expect(e.code).toBe('unchained_parts')
    expect(e.message).toContain('part 2')
  })

  it('saves an artifact whose id holds a line break under a one-line summary', async () => {
    const files = {
      ...BASE,
      'b/manifest.json': JSON.stringify({
        artifacts: [{ id: 'a\nb', kind: 'html_template', version: '', path: 'flow/page.gohtml' }],
      }),
    }
    const store = createMemoryStore(files)
    const ws = await openWorkspace(store)
    const ref: ArtifactRef = { bundle: 'b', kind: 'html_template', id: 'a\nb', version: '' }
    await applyPrepared(store, [await prepareArtifactSave(ws, ref, '<p>new</p>')], 'ok')
    const part = await prepareArtifactSave(ws, ref, '<p>new</p>')
    expect(part.summary).toBe('Update html_template a b')
  })
})
