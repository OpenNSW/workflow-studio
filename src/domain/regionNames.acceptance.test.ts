// Acceptance tests for #21a, unit layer: region names in `.layout` (`regions`), in the editor state and in a save.
// AT-N1 (collapsing or renaming never edits the workflow; an older studio ignores the new member) plus the design's cases
// for the `regions` read rules, `renameRegion`, re-keying through the ops, and save steps that take names only from the
// editor state. Fixture: test/fixtures/acceptance/workspace-tnsw-macros (see SOURCES.md there), npqs_workflow.json.
import { describe, expect, it } from 'vitest'
import type { ArtifactRef, WorkflowDefinition } from '@/domain/artifacts/types'
import { applyPrepared, prepareChain } from '@/domain/change'
import { loadEditorMeta, parseEditorMeta, serializeEditorMeta } from '@/domain/editorMeta'
import type { JsonValue } from '@/domain/json/parse'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { layoutPathFor } from '@/shared/paths'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { centresOf } from '@/canvas/graph/placement'
import { fillPositions, isDirty, layoutPartNeeded, type EditorState } from '@/domain/workflowEdit/state'
import {
  addNode,
  connect,
  deleteEdge,
  deleteNode,
  moveNode,
  moveOutEdge,
  renameEdge,
  renameNode,
  renameRegion,
  setEdgeCondition,
  setMapping,
  setNodeText,
  setWorkflowName,
  type EditOutcome,
} from '@/domain/workflowEdit/ops'
import { workflowSaveSteps, type WorkflowSaveInput } from '@/domain/workflowEdit/saveSteps'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import { spyStore } from '@/test/acceptance/spyStore'
import { olderParseEditorMeta, olderSerializeEditorMeta } from '@/test/acceptance/olderEditorMeta'

const WF_PATH = 'tnsw/npqs/npqs_workflow.json'
const LAYOUT = layoutPathFor(WF_PATH)!
const REF: ArtifactRef = { bundle: 'tnsw', kind: 'workflow', id: 'npqs-export-phytosanitary-reg', version: '' }
const SCHEMA = 'workflow-studio/layout@1'

// File indices in npqs_workflow.json.
const ROUTE_SPLIT = 2
const LAB_TESTING = 5
const LAB_SPLIT = 6
const LAB_JOIN = 7
const CLEARANCE = 47 // an EXCLUSIVE_SPLIT with no join: not a region

async function setup(layout?: string) {
  const files = fixtureFiles('workspace-tnsw-macros')
  if (layout !== undefined) files[LAYOUT] = layout
  const inner = createMemoryStore(files)
  const { store, calls } = spyStore(inner)
  const ws = await openWorkspace(store)
  const artifact = findArtifact(ws, REF)!
  if (artifact.model?.kind !== 'workflow') throw new Error('not a loaded workflow')
  const loaded = await loadEditorMeta(store, artifact)
  const definition = artifact.model.value
  const positions = fillPositions(
    loaded.meta.nodes,
    centresOf(layoutWorkflow(buildWorkflowGraph(definition), loaded.meta.nodes)),
  )
  const saved: EditorState = { definition, positions }
  const input = (present: EditorState, extra: Partial<WorkflowSaveInput> = {}): WorkflowSaveInput => ({
    ref: REF,
    present,
    saved,
    meta: loaded.meta,
    layoutSource: loaded.source,
    layoutReadError: null,
    baseEtag: artifact.source!.etag,
    ...extra,
  })
  return { files, store, calls, ws, artifact, loaded, definition, saved, input }
}

function ok(outcome: EditOutcome): EditorState {
  if (!outcome.ok) throw new Error(`refused: ${outcome.refusal.code} ${outcome.refusal.message}`)
  return outcome.state
}

function refusal(outcome: EditOutcome) {
  expect(outcome.ok, 'refused').toBe(false)
  if (outcome.ok) throw new Error('not refused')
  return outcome.refusal
}

/** A layout file's text as `JSON.stringify(…, null, 2)` writes it, with a trailing newline. */
const text = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`

const ids = (d: WorkflowDefinition): string[] => d.nodes.map((n) => n.id)

describe('AT-N1: collapsing never edits the workflow', () => {
  it('AT-N1: a region rename then Save writes only the .layout file, with regions after nodes, sorted', async () => {
    const { ws, store, calls, saved, input, files } = await setup()
    const present = ok(renameRegion(saved, LAB_SPLIT, 'Lab results'))
    expect(present.definition).toEqual(saved.definition)

    const parts = await prepareChain(ws, workflowSaveSteps(input(present)))
    await applyPrepared(store, parts, 'Edit workflow npqs-export-phytosanitary-reg')
    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => w.path)).toEqual([LAYOUT])
    expect(store.files()[WF_PATH]).toBe(files[WF_PATH])

    const written = calls[0].writes[0].text
    const root = JSON.parse(written) as Record<string, JsonValue>
    expect(Object.keys(root)).toEqual(['schema', 'nodes', 'regions'])
    expect(root.regions).toEqual([{ split: 'lab_result_split', name: 'Lab results' }])
  })

  it('AT-N1: an older studio keeps `regions` as an unknown member and writes the same bytes back', async () => {
    const { ws, store, calls, saved, input } = await setup()
    const named = ok(renameRegion(ok(renameRegion(saved, LAB_SPLIT, 'Lab results')), ROUTE_SPLIT, 'Routing'))
    const parts = await prepareChain(ws, workflowSaveSteps(input(named)))
    await applyPrepared(store, parts, 'Edit workflow npqs-export-phytosanitary-reg')
    const written = calls[0].writes.find((w) => w.path === LAYOUT)!.text

    const older = olderParseEditorMeta(written)
    expect(older).not.toBeNull()
    expect(older!.extra?.regions).toEqual([
      { split: 'lab_result_split', name: 'Lab results' },
      { split: 'route_split', name: 'Routing' },
    ])
    expect(older!.nodes.size).toBe(saved.definition.nodes.length)
    expect(olderSerializeEditorMeta(older!, ids(saved.definition))).toBe(written)
  })

  it('AT-N1: `regions` takes the slot an unknown member of that name would take, between sorted unknown members', () => {
    const source = text({
      schema: SCHEMA,
      nodes: [],
      aaa: 1,
      regions: [{ split: 'lab_result_split', name: 'Lab results' }],
      zzz: 2,
    })
    const meta = parseEditorMeta(source)
    expect(meta).not.toBeNull()
    expect(serializeEditorMeta(meta!, ['lab_result_split'])).toBe(source)
    expect(olderSerializeEditorMeta(olderParseEditorMeta(source)!, ['lab_result_split'])).toBe(source)
  })
})

describe('Design: the `regions` member of .layout', () => {
  const source = text({
    schema: SCHEMA,
    nodes: [],
    regions: [
      { split: 'route_split', name: 'Routing', note: 1 },
      { split: 'lab_result_split', name: 'Lab results' },
      { name: 'no split' },
      { split: 'route_split', name: 'a repeated split' },
      { split: 'visual_system_result_split', name: '' },
    ],
    zzz: true,
  })

  it('an array `regions` is modelled by split id, with unknown entry members kept, and left out of extra', () => {
    const meta = parseEditorMeta(source)!
    expect(meta.regions).toBeInstanceOf(Map)
    expect([...meta.regions!.keys()].sort()).toEqual(['lab_result_split', 'route_split'])
    expect(meta.regions!.get('route_split')).toEqual({ name: 'Routing', extra: { note: 1 } })
    expect(meta.regions!.get('lab_result_split')?.name).toBe('Lab results')
    expect(meta.regions!.get('lab_result_split')?.extra ?? {}).toEqual({})
    expect(meta.unmodelledRegions).toEqual([
      { name: 'no split' },
      { split: 'route_split', name: 'a repeated split' },
      { split: 'visual_system_result_split', name: '' },
    ])
    expect(meta.extra).toEqual({ zzz: true })
    expect(meta.regionsReadOnly).toBeUndefined()
  })

  it('modelled entries are written sorted by split, only for node ids, then the unmodelled ones in file order', () => {
    const meta = parseEditorMeta(source)!
    const unmodelled = [
      { name: 'no split' },
      { split: 'route_split', name: 'a repeated split' },
      { split: 'visual_system_result_split', name: '' },
    ]
    expect(serializeEditorMeta(meta, ['route_split', 'lab_result_split'])).toBe(
      text({
        schema: SCHEMA,
        nodes: [],
        regions: [
          { split: 'lab_result_split', name: 'Lab results' },
          { split: 'route_split', name: 'Routing', note: 1 },
          ...unmodelled,
        ],
        zzz: true,
      }),
    )
    expect(serializeEditorMeta(meta, ['lab_result_split'])).toBe(
      text({
        schema: SCHEMA,
        nodes: [],
        regions: [{ split: 'lab_result_split', name: 'Lab results' }, ...unmodelled],
        zzz: true,
      }),
    )
  })

  it('a layout without names has no `regions` member, so its bytes stay as they were', () => {
    const plain = text({ schema: SCHEMA, nodes: [{ id: 'start', x: 1, y: 2 }] })
    const meta = parseEditorMeta(plain)!
    expect(meta.regions === undefined || meta.regions.size === 0).toBe(true)
    expect(serializeEditorMeta(meta, ['start'])).toBe(plain)
  })

  it('a `regions` that isn’t a list stays in extra untouched, with a warning, and names are read-only', async () => {
    const odd = text({ schema: SCHEMA, nodes: [], regions: { lab_result_split: 'Lab' } })
    const meta = parseEditorMeta(odd)!
    expect(meta.extra).toEqual({ regions: { lab_result_split: 'Lab' } })
    expect(meta.regions === undefined || meta.regions.size === 0).toBe(true)
    expect(meta.regionsReadOnly).toBe(true)
    expect(serializeEditorMeta(meta, [])).toBe(odd)

    const { store, artifact } = await setup(odd)
    const loaded = await loadEditorMeta(store, artifact)
    expect(loaded.error).toBeNull()
    expect(loaded.warnings).toEqual([`${LAYOUT}: regions isn't a list; region names are read-only`])
  })

  it('a layout with a list `regions`, or with no layout file, loads with no warnings', async () => {
    const none = await setup()
    expect((await loadEditorMeta(none.store, none.artifact)).warnings).toEqual([])
    const listed = await setup(source)
    expect((await loadEditorMeta(listed.store, listed.artifact)).warnings).toEqual([])
  })
})

describe('Design: region names are part of the editor state', () => {
  it('renameRegion names a region by its split; the definition and positions stay as they were', async () => {
    const { saved } = await setup()
    const next = ok(renameRegion(saved, LAB_SPLIT, 'Lab results'))
    expect(next.regionNames?.get('lab_result_split')).toBe('Lab results')
    expect(next.definition).toBe(saved.definition)
    expect(next.positions).toBe(saved.positions)
  })

  it('renameRegion with the default name (the split’s name), trimmed, removes the entry', async () => {
    const { saved } = await setup()
    const named = ok(renameRegion(saved, LAB_SPLIT, 'Lab results'))
    const reset = ok(renameRegion(named, LAB_SPLIT, '  Lab Test Result (Per Item)  '))
    expect(reset.regionNames?.has('lab_result_split') ?? false).toBe(false)
    expect(isDirty(reset, saved)).toBe(false)
  })

  it('renameRegion refuses a node that isn’t a split, a join, and a split that starts no closed region', async () => {
    const { saved } = await setup()
    for (const index of [LAB_TESTING, LAB_JOIN, CLEARANCE, 999]) {
      expect(refusal(renameRegion(saved, index, 'Anything')).code, `node ${index}`).toBe('invalid_value')
    }
  })

  it('a name makes the editor dirty and needs the layout part; the same names don’t', async () => {
    const { saved } = await setup()
    const named = ok(renameRegion(saved, LAB_SPLIT, 'Lab results'))
    expect(isDirty(named, saved)).toBe(true)
    expect(layoutPartNeeded(named, saved)).toBe(true)
    const baseline: EditorState = { ...saved, regionNames: new Map([['lab_result_split', 'Lab results']]) }
    expect(isDirty(named, baseline)).toBe(false)
    expect(layoutPartNeeded(named, baseline)).toBe(false)
    expect(isDirty({ ...saved, regionNames: new Map() }, saved)).toBe(false)
  })

  it('renameNode re-keys the split’s name; deleteNode drops it', async () => {
    const { saved } = await setup()
    const named = ok(renameRegion(saved, LAB_SPLIT, 'Lab results'))
    const renamed = ok(renameNode(named, LAB_SPLIT, 'lab_split'))
    expect([...(renamed.regionNames ?? new Map()).entries()]).toEqual([['lab_split', 'Lab results']])
    const deleted = ok(deleteNode(named, LAB_SPLIT))
    expect(deleted.regionNames?.has('lab_result_split') ?? false).toBe(false)
  })

  it('every op keeps a name for a split it doesn’t touch', async () => {
    const { saved, definition } = await setup()
    const s: EditorState = { ...saved, regionNames: new Map([['route_split', 'Routing']]) }
    const edgeIndex = (id: string) => definition.edges.findIndex((e) => e.id === id)
    const routeEdge = edgeIndex('e_route_to_draw')
    const clearanceEdge = definition.edges.findIndex((e) => e.source_id === 'gw_consignment_clearance')
    const outcomes: [string, EditOutcome][] = [
      ['addNode', addNode(s, { type: 'TASK' }, { x: 10, y: 10 })],
      ['deleteNode', deleteNode(s, LAB_TESTING)],
      ['connect', connect(s, LAB_TESTING, 'end_success')],
      ['deleteEdge', deleteEdge(s, routeEdge)],
      ['renameNode', renameNode(s, LAB_TESTING, 'lab_testing_renamed')],
      ['renameEdge', renameEdge(s, routeEdge, 'e_route_renamed')],
      ['setNodeText', setNodeText(s, LAB_TESTING, 'name', 'Lab test')],
      ['setMapping', setMapping(s, LAB_TESTING, 'input_mapping', [{ key: 'a', value: 'b' }])],
      ['setEdgeCondition', setEdgeCondition(s, routeEdge, "item.x == 'y'")],
      ['moveOutEdge', moveOutEdge(s, clearanceEdge, 1)],
      ['setWorkflowName', setWorkflowName(s, 'Renamed')],
      ['moveNode', moveNode(s, LAB_TESTING, { x: 1, y: 2 })],
      ['renameRegion', renameRegion(s, LAB_SPLIT, 'Lab results')],
    ]
    for (const [name, outcome] of outcomes) {
      expect(ok(outcome).regionNames?.get('route_split'), name).toBe('Routing')
    }
  })
})

describe('Design: a save takes region names only from the editor state', () => {
  const layout = text({
    schema: SCHEMA,
    nodes: [],
    regions: [
      { split: 'lab_result_split', name: 'Old name', color: 'red' },
      { split: 'route_split', name: 'Routing' },
    ],
  })

  it('a renamed region keeps its entry’s unknown members; a name reset to the default is not brought back', async () => {
    const { ws, store, calls, saved, input, loaded } = await setup(layout)
    expect(loaded.meta.regions?.size).toBe(2)
    const baseline: EditorState = {
      ...saved,
      regionNames: new Map([
        ['lab_result_split', 'Old name'],
        ['route_split', 'Routing'],
      ]),
    }
    let present = ok(renameRegion(baseline, LAB_SPLIT, 'Lab results'))
    present = ok(renameRegion(present, ROUTE_SPLIT, 'Route Each Item to Lab Test or Visual Inspection'))
    expect(present.regionNames?.has('route_split') ?? false).toBe(false)

    const parts = await prepareChain(ws, workflowSaveSteps(input(present, { saved: baseline })))
    await applyPrepared(store, parts, 'Edit workflow npqs-export-phytosanitary-reg')
    expect(calls.map((c) => c.writes.map((w) => w.path))).toEqual([[LAYOUT]])
    const root = JSON.parse(calls[0].writes[0].text) as { regions: JsonValue }
    expect(root.regions).toEqual([{ split: 'lab_result_split', name: 'Lab results', color: 'red' }])
  })

  it('a renamed split doesn’t leave its old key behind', async () => {
    const { ws, store, calls, saved, input } = await setup(layout)
    const baseline: EditorState = { ...saved, regionNames: new Map([['lab_result_split', 'Old name']]) }
    const present = ok(renameNode(baseline, LAB_SPLIT, 'lab_split'))
    const parts = await prepareChain(ws, workflowSaveSteps(input(present, { saved: baseline })))
    await applyPrepared(store, parts, 'Edit workflow npqs-export-phytosanitary-reg')
    const root = JSON.parse(calls[0].writes.find((w) => w.path === LAYOUT)!.text) as { regions: JsonValue }
    expect(root.regions).toEqual([{ split: 'lab_split', name: 'Old name' }])
  })

  it('with a `regions` that isn’t a list, a move saves the layout with that member as it was', async () => {
    const odd = text({ schema: SCHEMA, nodes: [], regions: { lab_result_split: 'Lab' } })
    const { ws, store, calls, saved, input } = await setup(odd)
    const at = saved.positions.get('start')!
    const present = ok(moveNode(saved, 0, { x: at.x + 10, y: at.y }))
    const parts = await prepareChain(ws, workflowSaveSteps(input(present)))
    await applyPrepared(store, parts, 'Edit workflow npqs-export-phytosanitary-reg')
    const root = JSON.parse(calls[0].writes[0].text) as { regions: JsonValue }
    expect(root.regions).toEqual({ lab_result_split: 'Lab' })
  })
})
