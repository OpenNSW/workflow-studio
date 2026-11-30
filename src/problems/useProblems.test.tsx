// @vitest-environment node
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { findArtifact } from '@/domain/workspace'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { useProblems, type ProblemsState } from '@/problems/useProblems'
import { loadVariant, refOf } from '@/test/acceptance/validationFixtures'

const NO_PINS = new Map<string, 'macro' | 'task'>()
const MACRO = 'npqs_visual_sample_draw'

/** Runs the hook once, during a server render. */
function run(args: Parameters<typeof useProblems>[0]): ProblemsState {
  let out: ProblemsState | null = null
  function Probe() {
    out = useProblems(args)
    return null
  }
  renderToString(createElement(Probe))
  if (out === null) throw new Error('the hook did not run')
  return out
}

describe('useProblems', () => {
  it('gives the problems of the edits, their counts and a marker on the element they are at', async () => {
    const ws = await loadVariant('workspace-npqs')
    const ref = refOf(ws, 'npqs', 'workflow', MACRO)
    const def = (findArtifact(ws, ref)?.model as { value: WorkflowDefinition }).value
    const edited: WorkflowDefinition = {
      ...def,
      edges: def.edges.map((e, i) => (i === 1 ? { ...e, target_id: 'finish' } : e)),
    }
    const state = run({
      workspace: ws,
      pins: NO_PINS,
      edits: [{ ref, value: edited }],
      scope: [ref],
      workflow: ref,
      graph: buildWorkflowGraph(edited),
    })
    expect(state.failure).toBeNull()
    expect(state.counts).toEqual({ errors: 1, warnings: 0 })
    expect(state.markers.get('e1')?.severity).toBe('error')
  })

  it('has no markers without a graph, and no problems for a clean artifact', async () => {
    const ws = await loadVariant('workspace-npqs')
    const ref = refOf(ws, 'npqs', 'workflow', MACRO)
    const state = run({ workspace: ws, pins: NO_PINS, edits: [], scope: [ref] })
    expect(state.problems).toEqual([])
    expect(state.markers.size).toBe(0)
  })

  it('reports a check that throws, and keeps going', async () => {
    const ws = await loadVariant('workspace-npqs')
    const state = run({
      workspace: ws,
      pins: NO_PINS,
      edits: [],
      scope: () => {
        throw new Error('boom')
      },
    })
    expect(state.failure).toBe('boom')
    expect(state.problems).toEqual([])
  })
})
