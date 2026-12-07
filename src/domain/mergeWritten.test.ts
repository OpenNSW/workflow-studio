import { describe, expect, it } from 'vitest'
import { applyPrepared, mergeWritten, prepareChain, writtenPaths } from '@/domain/change'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace, prepareArtifactSave } from '@/domain/workspace'

const REF = { bundle: 'b', kind: 'workflow', id: 'w', version: '' }
const WF = { id: 'w', nodes: [{ id: 's', type: 'START' }], edges: [] }
const files = {
  'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] }),
  'b/w.json': JSON.stringify(WF, null, 2) + '\n',
}

describe('writtenPaths and mergeWritten', () => {
  it('lists nothing and merges to an equal workspace for a change that wrote nothing', async () => {
    const store = createMemoryStore(files)
    const ws = await openWorkspace(store)
    const parts = await prepareChain(ws, [(w) => prepareArtifactSave(w, REF, WF)])
    expect(writtenPaths(parts)).toEqual([])
    const applied = await applyPrepared(store, parts, 'Nothing')
    const merged = mergeWritten(ws, parts, applied)
    expect(merged.bundles[0]).toBe(ws.bundles[0])
  })

  it('takes the written artifact from the applied workspace, with its real etag', async () => {
    const store = createMemoryStore(files)
    const ws = await openWorkspace(store)
    const parts = await prepareChain(ws, [(w) => prepareArtifactSave(w, REF, { ...WF, name: 'N' })])
    const applied = await applyPrepared(store, parts, 'Edit')
    const merged = mergeWritten(ws, parts, applied)
    expect(findArtifact(merged, REF)?.source?.etag).not.toBe('pending')
    expect(findArtifact(merged, REF)).not.toBe(findArtifact(ws, REF))
  })
})
