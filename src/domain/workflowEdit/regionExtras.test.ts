// Members of a `.layout` regions entry that Studio doesn't know travel with the split: they survive a rename of the
// split and a reset of its name, an entry may have no name, and a split never gets two entries.
import { describe, expect, it } from 'vitest'
import type { ArtifactRef, WorkflowDefinition } from '@/domain/artifacts/types'
import { applyPrepared, prepareChain } from '@/domain/change'
import { loadEditorMeta, parseEditorMeta, serializeEditorMeta } from '@/domain/editorMeta'
import type { JsonValue } from '@/domain/json/parse'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { deleteNode, renameNode, renameRegion, type EditOutcome } from '@/domain/workflowEdit/ops'
import { workflowSaveSteps } from '@/domain/workflowEdit/saveSteps'
import { isDirty, layoutPartNeeded, type EditorState } from '@/domain/workflowEdit/state'

const REF: ArtifactRef = { bundle: 'b', kind: 'workflow', id: 'w', version: '' }
const LAYOUT = 'b/.layout/w.layout'
const SCHEMA = 'workflow-studio/layout@1'
const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'fan', type: 'GATEWAY', gateway_type: 'BATCH_SPLIT', name: 'Per item' },
    { id: 'work', type: 'TASK' },
    { id: 'merge', type: 'GATEWAY', gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 'fan' } },
    { id: 'end', type: 'END' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'fan' },
    { id: 'e1', source_id: 'fan', target_id: 'work' },
    { id: 'e2', source_id: 'work', target_id: 'merge' },
    { id: 'e3', source_id: 'merge', target_id: 'end' },
  ],
}
const text = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`

function ok(outcome: EditOutcome): EditorState {
  if (!outcome.ok) throw new Error(outcome.refusal.message)
  return outcome.state
}

/** The state the editor starts from for a layout holding `regions`. */
async function start(regions: unknown) {
  const store = createMemoryStore({
    'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] }),
    'b/w.json': `${JSON.stringify(definition, null, 2)}\n`,
    [LAYOUT]: text({ schema: SCHEMA, nodes: [], regions }),
  })
  const ws = await openWorkspace(store)
  const artifact = findArtifact(ws, REF)!
  const loaded = await loadEditorMeta(store, artifact)
  const names = new Map<string, string>()
  const extras = new Map<string, Record<string, JsonValue>>()
  for (const [split, region] of loaded.meta.regions ?? []) {
    if (region.name !== undefined) names.set(split, region.name)
    if (region.extra !== undefined) extras.set(split, region.extra)
  }
  const saved: EditorState = {
    definition,
    positions: new Map(),
    regionNames: names,
    regionExtras: extras,
    ...(loaded.meta.regionsReadOnly ? { regionsReadOnly: true } : {}),
  }
  const save = async (present: EditorState): Promise<JsonValue> => {
    const steps = workflowSaveSteps({
      ref: REF,
      present,
      saved,
      meta: loaded.meta,
      layoutSource: loaded.source,
      layoutReadError: null,
      baseEtag: artifact.source!.etag,
    })
    const parts = await prepareChain(ws, steps)
    await applyPrepared(store, parts, 'Edit workflow w')
    return (JSON.parse(store.files()[LAYOUT]) as { regions?: JsonValue }).regions ?? null
  }
  return { saved, save, meta: loaded.meta }
}

describe('a region entry’s other members', () => {
  it('survive a rename of the split node, which moves the whole entry', async () => {
    const { saved, save } = await start([{ split: 'fan', name: 'Lab', color: 'red' }])
    expect(await save(ok(renameNode(saved, 1, 'fan_out')))).toEqual([{ split: 'fan_out', name: 'Lab', color: 'red' }])
  })

  it('survive a reset of the name to the default, which keeps the entry without a name', async () => {
    const { saved, save } = await start([{ split: 'fan', name: 'Lab', color: 'red' }])
    const reset = ok(renameRegion(saved, 1, ''))
    expect(reset.regionNames?.has('fan')).toBe(false)
    expect(isDirty(reset, saved)).toBe(true)
    expect(await save(reset)).toEqual([{ split: 'fan', color: 'red' }])
  })

  it('go when the split node is deleted', async () => {
    const { saved, save } = await start([{ split: 'fan', name: 'Lab', color: 'red' }])
    expect(await save(ok(deleteNode(saved, 1)))).toBeNull()
  })

  it('are kept when only the name changes', async () => {
    const { saved, save } = await start([{ split: 'fan', name: 'Lab', color: 'red' }])
    expect(await save(ok(renameRegion(saved, 1, 'Other')))).toEqual([{ split: 'fan', name: 'Other', color: 'red' }])
  })

  it('a rename of the split is a layout change even with the name untouched', async () => {
    const { saved } = await start([{ split: 'fan', color: 'red' }])
    const renamed = ok(renameNode(saved, 1, 'fan_out'))
    expect(layoutPartNeeded(renamed, saved)).toBe(true)
  })
})

describe('an entry with no name', () => {
  const source = text({ schema: SCHEMA, nodes: [], regions: [{ split: 'fan', color: 'red' }] })

  it('is modelled, not left unmodelled, and round-trips byte for byte', () => {
    const meta = parseEditorMeta(source)!
    expect(meta.regions?.get('fan')).toEqual({ extra: { color: 'red' } })
    expect(meta.unmodelledRegions).toBeUndefined()
    expect(serializeEditorMeta(meta, ['fan'])).toBe(source)
  })

  it('takes a name later in the same entry, so the split has one entry', async () => {
    const { saved, save } = await start([{ split: 'fan', color: 'red' }])
    expect(await save(ok(renameRegion(saved, 1, 'Lab')))).toEqual([{ split: 'fan', name: 'Lab', color: 'red' }])
  })

  it('an entry whose name isn’t a non-empty string stays unmodelled', () => {
    const meta = parseEditorMeta(text({ schema: SCHEMA, nodes: [], regions: [{ split: 'fan', name: 3 }] }))!
    expect(meta.regions).toBeUndefined()
    expect(meta.unmodelledRegions).toEqual([{ split: 'fan', name: 3 }])
  })
})

describe('a repeated split', () => {
  it('a file that holds two entries for a split keeps the later one as it was when the layout is saved', async () => {
    const { saved, save } = await start([
      { split: 'fan', color: 'red' },
      { split: 'fan', name: 'Duplicate' },
    ])
    expect(await save(ok(renameRegion(saved, 1, 'Lab')))).toEqual([
      { split: 'fan', name: 'Lab', color: 'red' },
      { split: 'fan', name: 'Duplicate' },
    ])
  })
})

describe('region names that are read-only', () => {
  it('renameRegion refuses with regions_read_only', async () => {
    const { saved } = await start({ fan: 'Lab' })
    expect(saved.regionsReadOnly).toBe(true)
    const outcome = renameRegion(saved, 1, 'Other')
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.refusal.code).toBe('regions_read_only')
  })

  it('a save that would drop names refuses instead, and one with none leaves the member as it was', async () => {
    const { saved, save, meta } = await start({ fan: 'Lab' })
    expect(meta.regionsReadOnly).toBe(true)
    const withName: EditorState = { ...saved, regionNames: new Map([['fan', 'Sneaked in']]) }
    await expect(save(withName)).rejects.toMatchObject({ code: 'regions_read_only' })
    const moved: EditorState = { ...saved, positions: new Map([['start', { x: 1, y: 1 }]]) }
    expect(await save(moved)).toEqual({ fan: 'Lab' })
  })
})
