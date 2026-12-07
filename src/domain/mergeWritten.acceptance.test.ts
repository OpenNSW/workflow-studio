// @vitest-environment node
// Acceptance tests for #5 (edit workflows), unit layer: merging what one change wrote into the workspace the app holds.
// Fixtures: test/fixtures/acceptance/workspace-npqs and workspace-tnsw-npqs (see SOURCES.md in each), over a memory
// store.
import { describe, expect, it } from 'vitest'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { PENDING_ETAG, applyPrepared, mergeWritten, prepareChain, writtenPaths } from '@/domain/change'
import { prepareEditorMetaSave } from '@/domain/editorMeta'
import { createMemoryStore } from '@/domain/memoryStore'
import {
  findArtifact,
  openWorkspace,
  prepareArtifactSave,
  prepareCreateArtifacts,
  type Workspace,
} from '@/domain/workspace'
import { fixtureFiles, MANIFEST, WF } from '@/test/acceptance/fixtureFiles'

const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'
const WF_REF: ArtifactRef = { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw', version: '' }
const TEMPLATE_REF: ArtifactRef = {
  bundle: 'npqs',
  kind: 'task_template',
  id: 'npqs-visual-sample-draw--review',
  version: '',
}

async function open(fixture: string) {
  const store = createMemoryStore(fixtureFiles(fixture))
  return { store, ws: await openWorkspace(store) }
}

function valueOf(ws: Workspace, ref: ArtifactRef): Record<string, unknown> {
  const a = findArtifact(ws, ref)!
  return (a.model as { value: Record<string, unknown> }).value
}

const meta = { nodes: new Map([['start', { x: 1, y: 2 }]]) }

describe('AT-D2: mergeWritten', () => {
  it('AT-D2: a written artifact is swapped in settled; an unwritten one keeps current’s object; layout paths are ignored', async () => {
    const { store, ws } = await open('workspace-npqs')
    const parts = await prepareChain(ws, [
      (w) => prepareArtifactSave(w, WF_REF, { ...valueOf(w, WF_REF), name: 'Merged' }),
      (w) => prepareEditorMetaSave(w, WF_REF, meta, null),
    ])
    expect(writtenPaths(parts)).toEqual([WF, LAYOUT])
    const applied = await applyPrepared(store, parts, 'Edit workflow npqs_visual_sample_draw')
    const current: Workspace = { ...ws, plugins: { ...ws.plugins } }
    const merged = mergeWritten(current, parts, applied)

    const wf = findArtifact(merged, WF_REF)!
    expect(wf.source?.text).toBe(store.files()[WF])
    expect(wf.source?.etag).not.toBe(PENDING_ETAG)
    expect(wf.source?.etag).toBe(findArtifact(applied.workspace, WF_REF)!.source!.etag)
    expect((wf.model as { value: { name: string } }).value.name).toBe('Merged')
    expect(findArtifact(merged, TEMPLATE_REF)).toBe(findArtifact(current, TEMPLATE_REF))
    expect(merged.bundles.flatMap((b) => b.artifacts).map((a) => a.path)).not.toContain(LAYOUT)
    expect(merged.bundles.flatMap((b) => b.artifacts)).toHaveLength(ws.bundles.flatMap((b) => b.artifacts).length)
    expect(merged.plugins).toBe(current.plugins)
    expect(merged.format).toBe(current.format)
  })

  it('AT-D2: a manifest write brings in the new artifact and keeps current’s objects for unwritten ones', async () => {
    const { store, ws } = await open('workspace-npqs')
    const parts = await prepareChain(ws, [
      (w) =>
        prepareCreateArtifacts(w, [
          {
            bundle: 'npqs',
            id: 'npqs-new-flow',
            kind: 'workflow',
            path: 'npqs-new-flow/workflow.json',
            value: {
              id: 'npqs-new-flow',
              nodes: [
                { id: 'start', type: 'START' },
                { id: 'end', type: 'END' },
              ],
              edges: [{ id: 'e1', source_id: 'start', target_id: 'end' }],
            },
          },
        ]),
    ])
    expect(writtenPaths(parts)).toContain(MANIFEST)
    const applied = await applyPrepared(store, parts, 'Add workflow npqs-new-flow')
    const merged = mergeWritten(ws, parts, applied)
    const created = findArtifact(merged, { bundle: 'npqs', kind: 'workflow', id: 'npqs-new-flow', version: '' })
    expect(created).toBeDefined()
    expect(created!.source?.etag).not.toBe(PENDING_ETAG)
    expect(merged.bundles.find((b) => b.name === 'npqs')!.manifestSource?.text).toBe(store.files()[MANIFEST])
    for (const a of ws.bundles.find((b) => b.name === 'npqs')!.artifacts) {
      expect(findArtifact(merged, a.ref), a.path).toBe(a)
    }
  })

  it('AT-D2: a bundle nothing was written in keeps current’s object', async () => {
    const { store, ws } = await open('workspace-tnsw-npqs')
    const parts = await prepareChain(ws, [
      (w) => prepareArtifactSave(w, WF_REF, { ...valueOf(w, WF_REF), name: 'Merged' }),
    ])
    const applied = await applyPrepared(store, parts, 'Edit workflow npqs_visual_sample_draw')
    const merged = mergeWritten(ws, parts, applied)
    expect(merged.bundles.find((b) => b.name === 'tnsw')).toBe(ws.bundles.find((b) => b.name === 'tnsw'))
    expect(merged.bundles.map((b) => b.name)).toEqual(ws.bundles.map((b) => b.name))
  })
})
