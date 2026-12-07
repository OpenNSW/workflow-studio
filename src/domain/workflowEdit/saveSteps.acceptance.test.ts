// @vitest-environment node
// Acceptance tests for #5 (edit workflows), unit layer: the pure save-steps builder over #14's prepare and apply, on a
// memory store wrapped to record every applyChange call.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there).
import { describe, expect, it } from 'vitest'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { applyPrepared, prepareChain } from '@/domain/change'
import { loadEditorMeta, parseEditorMeta } from '@/domain/editorMeta'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { centresOf } from '@/canvas/graph/placement'
import { fixtureFiles, WF } from '@/test/acceptance/fixtureFiles'
import { spyStore } from '@/test/acceptance/spyStore'
import { fillPositions, layoutPartNeeded, type EditorState } from '@/domain/workflowEdit/state'
import { addNode, moveNode, setWorkflowName, type EditOutcome } from '@/domain/workflowEdit/ops'
import { CONFLICT_MESSAGE, workflowSaveSteps, type WorkflowSaveInput } from '@/domain/workflowEdit/saveSteps'
import { gateSave } from '@/domain/saveCheck'

const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'
const REF: ArtifactRef = { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw', version: '' }

async function setup() {
  const files = fixtureFiles('workspace-npqs')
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
  return { files, inner, store, calls, ws, saved, input }
}

function ok(outcome: EditOutcome): EditorState {
  if (!outcome.ok) throw new Error(`refused: ${outcome.refusal.code}`)
  return outcome.state
}

async function rejection(run: () => Promise<unknown>): Promise<StudioError> {
  try {
    await run()
  } catch (e) {
    expect(e).toBeInstanceOf(StudioError)
    return e as StudioError
  }
  throw new Error('expected a rejection')
}

describe('Decision: the layout is written on structural or move edits only, with every position', () => {
  it('Decision: a property-only edit (the workflow name) writes the workflow file alone', async () => {
    const { ws, store, calls, saved, input } = await setup()
    const present = ok(setWorkflowName(saved, 'Renamed flow'))
    expect(layoutPartNeeded(present, saved)).toBe(false)
    const parts = await prepareChain(ws, workflowSaveSteps(input(present)))
    gateSave(parts, { pins: new Map() })
    await applyPrepared(store, parts, 'Edit workflow npqs_visual_sample_draw')
    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => w.path)).toEqual([WF])
    expect((JSON.parse(calls[0].writes[0].text) as { name: string }).name).toBe('Renamed flow')
  })

  it('Decision: the first structural edit writes every drawn node’s position, the auto-placed ones included', async () => {
    const { ws, store, calls, saved, input } = await setup()
    const present = ok(addNode(saved, { type: 'TASK' }, { x: 900, y: 300 }))
    expect(layoutPartNeeded(present, saved)).toBe(true)
    const parts = await prepareChain(ws, workflowSaveSteps(input(present)))
    await applyPrepared(store, parts, 'Edit workflow npqs_visual_sample_draw')
    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => w.path).sort()).toEqual([WF, LAYOUT].sort())
    const layout = parseEditorMeta(calls[0].writes.find((w) => w.path === LAYOUT)!.text)
    expect(layout).not.toBeNull()
    expect([...layout!.nodes.keys()].sort()).toEqual(['end', 'review_application', 'start', 'task_1'])
    for (const id of ['start', 'review_application', 'end']) {
      expect(layout!.nodes.get(id), id).toEqual({ x: saved.positions.get(id)!.x, y: saved.positions.get(id)!.y })
    }
    expect(layout!.nodes.get('task_1')).toEqual({ x: 900, y: 300 })
  })

  it('Decision: a move writes the layout alone; the workflow file is not written', async () => {
    const { ws, store, calls, saved, input } = await setup()
    const at = saved.positions.get('start')!
    const present = ok(moveNode(saved, 0, { x: at.x + 10, y: at.y }))
    const parts = await prepareChain(ws, workflowSaveSteps(input(present)))
    await applyPrepared(store, parts, 'Edit workflow npqs_visual_sample_draw')
    expect(calls).toHaveLength(1)
    expect(calls[0].writes.map((w) => w.path)).toEqual([LAYOUT])
    expect(parseEditorMeta(calls[0].writes[0].text)!.nodes.get('start')).toEqual({ x: at.x + 10, y: at.y })
  })
})

describe('AT-D11 (unit): a stale base etag is a conflict before any store call', () => {
  it('AT-D11 (unit): the workflow step refuses with CONFLICT_MESSAGE when the workspace etag differs from baseEtag', async () => {
    const { ws, calls, saved, input } = await setup()
    const present = ok(setWorkflowName(saved, 'Renamed flow'))
    const err = await rejection(() => prepareChain(ws, workflowSaveSteps(input(present, { baseEtag: '"sha256:0"' }))))
    expect(err.code).toBe('conflict')
    expect(err.message).toBe(CONFLICT_MESSAGE(WF))
    expect(err.path).toBe(WF)
    expect(calls).toHaveLength(0)
  })

  it('AT-D11 (unit): CONFLICT_MESSAGE names the file, says nothing was saved and how to get out', () => {
    const message = CONFLICT_MESSAGE(WF)
    expect(message).toContain(WF)
    expect(message).toMatch(/changed since this editor opened it/)
    expect(message).toMatch(/nothing was saved/i)
    expect(message).toMatch(/discard/i)
  })
})

describe('Failure mode: an unreadable layout file', () => {
  it('a move is refused with layout_unreadable; a property-only edit still saves', async () => {
    const { ws, store, calls, saved, input } = await setup()
    const at = saved.positions.get('start')!
    const moved = ok(moveNode(saved, 0, { x: at.x + 10, y: at.y }))
    const err = await rejection(async () =>
      prepareChain(ws, workflowSaveSteps(input(moved, { layoutReadError: 'permission denied' }))),
    )
    expect(err.code).toBe('layout_unreadable')
    expect(calls).toHaveLength(0)

    const renamed = ok(setWorkflowName(saved, 'Renamed flow'))
    const parts = await prepareChain(ws, workflowSaveSteps(input(renamed, { layoutReadError: 'permission denied' })))
    await applyPrepared(store, parts, 'Edit workflow npqs_visual_sample_draw')
    expect(calls.map((c) => c.writes.map((w) => w.path))).toEqual([[WF]])
  })
})
