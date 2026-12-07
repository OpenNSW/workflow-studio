// Carried from 21a's review 2: a repeated `regions` split and a repeated `nodes` id follow one rule, keep and don't
// collapse. The first entry is modelled; each later one is kept as an unmodelled entry and written back as it was, by
// the layout file's own read and write and by a workflow save that rewrites the layout.
// Fixture: test/fixtures/acceptance/workspace-tnsw-macros (see SOURCES.md there), npqs_workflow.json.
import { describe, expect, it } from 'vitest'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { applyPrepared, prepareChain } from '@/domain/change'
import { loadEditorMeta, parseEditorMeta, serializeEditorMeta } from '@/domain/editorMeta'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { layoutPathFor } from '@/shared/paths'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { centresOf } from '@/canvas/graph/placement'
import { fillPositions, type EditorState } from '@/domain/workflowEdit/state'
import { moveNode, renameRegion } from '@/domain/workflowEdit/ops'
import { workflowSaveSteps } from '@/domain/workflowEdit/saveSteps'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import { spyStore } from '@/test/acceptance/spyStore'

const WF_PATH = 'tnsw/npqs/npqs_workflow.json'
const LAYOUT = layoutPathFor(WF_PATH)!
const REF: ArtifactRef = { bundle: 'tnsw', kind: 'workflow', id: 'npqs-export-phytosanitary-reg', version: '' }
const SCHEMA = 'workflow-studio/layout@1'
const LAB_SPLIT = 6
const ROUTE_SPLIT = 2
const text = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`

const DUP_NODES = [
  { id: 'start', x: 10, y: 20 },
  { id: 'start', x: 99, y: 99, note: 'second' },
]
const DUP_REGIONS = [
  { split: 'lab_result_split', name: 'First' },
  { split: 'lab_result_split', name: 'Second', color: 'red' },
]

async function save(layout: string, edit: (s: EditorState) => EditorState) {
  const files = fixtureFiles('workspace-tnsw-macros')
  files[LAYOUT] = layout
  const { store, calls } = spyStore(createMemoryStore(files))
  const ws = await openWorkspace(store)
  const artifact = findArtifact(ws, REF)!
  if (artifact.model?.kind !== 'workflow') throw new Error('not a loaded workflow')
  const loaded = await loadEditorMeta(store, artifact)
  const definition = artifact.model.value
  const positions = fillPositions(
    loaded.meta.nodes,
    centresOf(layoutWorkflow(buildWorkflowGraph(definition), loaded.meta.nodes)),
  )
  const regionNames = new Map<string, string>()
  for (const [split, r] of loaded.meta.regions ?? []) if (r.name !== undefined) regionNames.set(split, r.name)
  const saved: EditorState = { definition, positions, regionNames }
  const present = edit(saved)
  const parts = await prepareChain(
    ws,
    workflowSaveSteps({
      ref: REF,
      present,
      saved,
      meta: loaded.meta,
      layoutSource: loaded.source,
      layoutReadError: null,
      baseEtag: artifact.source!.etag,
    }),
  )
  await applyPrepared(store, parts, 'Edit workflow npqs-export-phytosanitary-reg')
  const write = calls.flatMap((c) => c.writes).find((w) => w.path === LAYOUT)
  expect(write, 'the layout is written').toBeDefined()
  return JSON.parse(write!.text) as { nodes: unknown[]; regions?: unknown[] }
}

const ok = <T>(o: { ok: true; state: T } | { ok: false; refusal: { message: string } }): T => {
  if (!o.ok) throw new Error(o.refusal.message)
  return o.state
}

describe('Carried: duplicate layout entries are kept, not collapsed', () => {
  it('Carried: a repeated nodes id keeps the first as the position and the rest unmodelled, written back as they were', () => {
    const source = text({ schema: SCHEMA, nodes: DUP_NODES })
    const meta = parseEditorMeta(source)!
    expect(meta.nodes.get('start')).toEqual({ x: 10, y: 20 })
    expect(meta.unmodelledNodes).toEqual([DUP_NODES[1]])
    expect(serializeEditorMeta(meta, ['start'])).toBe(source)
  })

  it('Carried: a repeated regions split keeps the first as the name and the rest unmodelled, written back as they were', () => {
    const source = text({ schema: SCHEMA, nodes: [], regions: DUP_REGIONS })
    const meta = parseEditorMeta(source)!
    expect(meta.regions?.get('lab_result_split')).toEqual({ name: 'First' })
    expect(meta.unmodelledRegions).toEqual([DUP_REGIONS[1]])
    // Modelled entries are written only for splits that are node ids, as for nodes.
    expect(serializeEditorMeta(meta, ['lab_result_split'])).toBe(source)
    expect(JSON.parse(serializeEditorMeta(meta, []))).toEqual({ schema: SCHEMA, nodes: [], regions: [DUP_REGIONS[1]] })
  })

  it('Carried: a save that moves a node keeps the repeated nodes entry and the repeated regions entry', async () => {
    const root = await save(text({ schema: SCHEMA, nodes: DUP_NODES, regions: DUP_REGIONS }), (s) => {
      const at = s.positions.get('end') ?? [...s.positions.values()][1]
      return ok(moveNode(s, 1, { x: at.x + 10, y: at.y }))
    })
    expect(root.nodes).toContainEqual(DUP_NODES[1])
    expect(root.regions).toEqual(DUP_REGIONS)
  })

  it('Carried: a save that renames another region keeps the repeated regions entry as it was', async () => {
    const root = await save(text({ schema: SCHEMA, nodes: DUP_NODES, regions: DUP_REGIONS }), (s) =>
      ok(renameRegion(s, ROUTE_SPLIT, 'Routing')),
    )
    expect(root.nodes).toContainEqual(DUP_NODES[1])
    expect(root.regions).toContainEqual(DUP_REGIONS[0])
    expect(root.regions).toContainEqual(DUP_REGIONS[1])
    expect(root.regions).toContainEqual({ split: 'route_split', name: 'Routing' })
  })

  it('Carried: renaming the repeated split names the first entry and keeps the later one as it was', async () => {
    const root = await save(text({ schema: SCHEMA, nodes: DUP_NODES, regions: DUP_REGIONS }), (s) =>
      ok(renameRegion(s, LAB_SPLIT, 'Lab results')),
    )
    expect(root.regions).toEqual([{ split: 'lab_result_split', name: 'Lab results' }, DUP_REGIONS[1]])
  })
})
