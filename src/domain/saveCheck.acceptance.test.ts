// @vitest-environment node
// Acceptance tests for #5 (edit workflows), unit layer: the gate every save goes through. Rewritten for #7 (approved by
// the human, 2026-11-27): #7 binds the active check to TNSW's rules (tnswSaveCheck) and retires the minimum check, so
// the cases keep their intent with #7's problem codes.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), edited in memory per case.
import { describe, expect, it } from 'vitest'
import type { ArtifactRef, WorkflowDefinition } from '@/domain/artifacts/types'
import { prepareChain } from '@/domain/change'
import { prepareEditorMetaSave, type WorkflowEditorMeta } from '@/domain/editorMeta'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import { findArtifact, openWorkspace, prepareArtifactSave } from '@/domain/workspace'
import { fixtureFiles, WF } from '@/test/acceptance/fixtureFiles'
import { SaveCheckError, activeSaveCheck, gateSave, type SaveProblem } from '@/domain/saveCheck'
import { tnswSaveCheck } from '@/domain/validation/saveGate'

const REF: ArtifactRef = { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw', version: '' }

/** #2's AT-N2 fixture: e2 targets a missing node "finish", and a fourth node repeats the id "start". */
function brokenFiles(): Record<string, string> {
  const files = fixtureFiles('workspace-npqs')
  const wf = JSON.parse(files[WF]) as { nodes: object[]; edges: { id: string; target_id: string }[] }
  wf.edges[1].target_id = 'finish'
  wf.nodes.push({ id: 'start', type: 'END' })
  files[WF] = JSON.stringify(wf, null, 2) + '\n'
  return files
}

async function open(files: Record<string, string>) {
  const ws = await openWorkspace(createMemoryStore(files))
  const a = findArtifact(ws, REF)!
  if (a.model?.kind !== 'workflow') throw new Error('not a loaded workflow')
  return { ws, value: a.model.value }
}

const META: WorkflowEditorMeta = {
  nodes: new Map([
    ['start', { x: 100, y: 100 }],
    ['review_application', { x: 300, y: 100 }],
    ['end', { x: 500, y: 100 }],
  ]),
}

function gateError(run: () => unknown): SaveCheckError {
  try {
    run()
  } catch (e) {
    expect(e).toBeInstanceOf(SaveCheckError)
    expect(e).toBeInstanceOf(StudioError)
    return e as SaveCheckError
  }
  throw new Error('expected gateSave to throw')
}

const pick = (ps: SaveProblem[]) => ps.map(({ severity, code, path, pointer }) => ({ severity, code, path, pointer }))

describe('AT-D6: the gate blocks only on problems in the files a save writes', () => {
  it('AT-D6: a layout-only save of #2’s AT-N2 fixture is not blocked', async () => {
    const { ws, value } = await open(brokenFiles())
    const parts = await prepareChain(ws, [
      (w) => prepareArtifactSave(w, REF, value),
      (w) => prepareEditorMetaSave(w, REF, META, null),
    ])
    expect(parts[0].writes).toHaveLength(0)
    expect(() => gateSave(parts, { pins: new Map() })).not.toThrow()
  })

  it('AT-D6: a workflow write of the same fixture is blocked with the repeated id and the missing endpoint', async () => {
    const { ws, value } = await open(brokenFiles())
    const parts = await prepareChain(ws, [(w) => prepareArtifactSave(w, REF, { ...value, name: 'Edited' })])
    const err = gateError(() => gateSave(parts, { pins: new Map() }))
    expect(err.code).toBe('save_check_failed')
    expect(pick(err.problems)).toEqual(
      expect.arrayContaining([
        { severity: 'error', code: 'duplicate_node_id', path: WF, pointer: '/nodes/3/id' },
        { severity: 'error', code: 'edge_missing_node', path: WF, pointer: '/edges/1/target_id' },
      ]),
    )
    const dup = err.problems.find((p) => p.code === 'duplicate_node_id' && p.pointer === '/nodes/3/id')!
    expect(dup.message).toMatch(/(^|[^\w])start([^\w]|$)/)
    const missing = err.problems.find((p) => p.code === 'edge_missing_node')!
    expect(missing.message).toMatch(/\be2\b[^]*\bfinish\b|\bfinish\b[^]*\be2\b/)
  })

  it('AT-D6: the active check is #7’s TNSW check', () => {
    expect(activeSaveCheck).toBe(tnswSaveCheck)
  })
})

describe('AT-N3 (unit): the active check', () => {
  it('AT-N3 (unit): a workflow with no START node is refused with no_start', async () => {
    const { ws, value } = await open(fixtureFiles('workspace-npqs'))
    const noStart: WorkflowDefinition = {
      ...value,
      nodes: value.nodes.filter((n) => n.id !== 'start'),
      edges: value.edges.filter((e) => e.source_id !== 'start'),
    }
    const parts = await prepareChain(ws, [(w) => prepareArtifactSave(w, REF, noStart)])
    const problems = tnswSaveCheck(parts, { pins: new Map() })
    const found = problems.filter((p) => p.code === 'no_start')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ severity: 'error', path: WF })
    // #5's UI AT-N3 reads this phrase in the refusal's alert.
    expect(found[0].message).toContain('There is no START node')
    const err = gateError(() => gateSave(parts, { pins: new Map() }))
    expect(err.problems.map((p) => p.code)).toContain('no_start')
  })

  it('AT-N3 (unit): empty and repeated ids, a second START and a missing endpoint are reported where they are', async () => {
    const { ws, value } = await open(fixtureFiles('workspace-npqs'))
    const broken: WorkflowDefinition = {
      ...value,
      nodes: [...value.nodes, { id: '', type: 'TASK' }, { id: 'start_2', type: 'START' }],
      edges: [
        ...value.edges,
        { id: 'e1', source_id: 'start', target_id: 'end' },
        { id: '', source_id: 'end', target_id: 'nope' },
      ],
    }
    const parts = await prepareChain(ws, [(w) => prepareArtifactSave(w, REF, broken)])
    const all = tnswSaveCheck(parts, { pins: new Map() })
    expect(pick(all)).toEqual(
      expect.arrayContaining([
        { severity: 'error', code: 'empty_id', path: WF, pointer: '/nodes/3/id' },
        { severity: 'error', code: 'duplicate_edge_id', path: WF, pointer: '/edges/2/id' },
        { severity: 'error', code: 'empty_id', path: WF, pointer: '/edges/3/id' },
        { severity: 'error', code: 'edge_missing_node', path: WF, pointer: '/edges/3/target_id' },
      ]),
    )
    // A second START is a warning (TNSW uses only the first), on start_2.
    const extra = all.filter((p) => p.code === 'extra_start')
    expect(extra).toHaveLength(1)
    expect(extra[0]).toMatchObject({ severity: 'warning', path: WF })
    expect(extra[0].pointer).toMatch(/^\/nodes\/4(\/|$)/)
  })

  it('AT-N3 (unit): the fixture as loaded passes', async () => {
    const { ws, value } = await open(fixtureFiles('workspace-npqs'))
    const parts = await prepareChain(ws, [(w) => prepareArtifactSave(w, REF, { ...value, name: 'Edited' })])
    expect(tnswSaveCheck(parts, { pins: new Map() })).toEqual([])
    expect(gateSave(parts, { pins: new Map() })).toEqual([])
  })
})
