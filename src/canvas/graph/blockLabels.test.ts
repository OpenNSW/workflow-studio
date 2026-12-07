import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { findBlocks } from '@/domain/workflowBlocks'
import { blockLabel, decisionSummary } from '@/canvas/graph/blockLabels'
import { leadingComparison } from '@/canvas/graph/format'

/** start → pick ⟨lab | visual | none⟩ → merge → after → end; pick is unnamed, `stage` names a run. */
const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'pick_gw', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' },
    { id: 'n2_1_lab_testing', type: 'TASK' },
    { id: 'visual', type: 'TASK', name: 'Visual check' },
    { id: 'skip', type: 'TASK' },
    { id: 'merge', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_JOIN' },
    { id: 'after', type: 'TASK' },
    { id: 'end', type: 'END' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'pick_gw' },
    { id: 'e1', source_id: 'pick_gw', target_id: 'n2_1_lab_testing', condition: "item.inspection_type == 'lab' && x" },
    { id: 'e2', source_id: 'pick_gw', target_id: 'visual', condition: "item.inspection_type == 'visual'" },
    { id: 'e3', source_id: 'pick_gw', target_id: 'skip', condition: 'item.inspection_type in [nil]' },
    { id: 'e4', source_id: 'n2_1_lab_testing', target_id: 'merge' },
    { id: 'e5', source_id: 'visual', target_id: 'merge' },
    { id: 'e6', source_id: 'skip', target_id: 'merge' },
    { id: 'e7', source_id: 'merge', target_id: 'after' },
    { id: 'e8', source_id: 'after', target_id: 'end' },
  ],
}

describe('leadingComparison', () => {
  it('reads the variable and value of the first comparison', () => {
    expect(leadingComparison("a.b == 'x' && c")).toEqual({ variable: 'a.b', value: 'x' })
    expect(leadingComparison("a != 'x'")).toEqual({ variable: 'a', value: 'not x' })
    expect(leadingComparison("a in [nil, 'y']")).toEqual({ variable: 'a', value: 'none/y' })
    expect(leadingComparison('any(list, .x)')).toBeNull()
  })
})

describe('decisionSummary', () => {
  it('names the variable every out-edge compares and its values in edge order', () => {
    expect(decisionSummary(definition, 1)).toBe('by item.inspection_type: lab | visual | none')
  })

  it('says "otherwise" for an edge with no condition and lists a repeated value once', () => {
    const d: WorkflowDefinition = {
      ...definition,
      edges: definition.edges.map((e) =>
        e.id === 'e3'
          ? { ...e, condition: undefined }
          : e.id === 'e2'
            ? { ...e, condition: "item.inspection_type == 'lab'" }
            : e,
      ),
    }
    expect(decisionSummary(d, 1)).toBe('by item.inspection_type: lab | otherwise')
  })

  it('is null for mixed variables, an unreadable condition, a node with fewer than two out-edges, or no node', () => {
    const mixed = {
      ...definition,
      edges: definition.edges.map((e) => (e.id === 'e2' ? { ...e, condition: "other == 'v'" } : e)),
    }
    expect(decisionSummary(mixed, 1)).toBeNull()
    const odd = { ...definition, edges: definition.edges.map((e) => (e.id === 'e2' ? { ...e, condition: 'f(x)' } : e)) }
    expect(decisionSummary(odd, 1)).toBeNull()
    expect(decisionSummary(definition, 6)).toBeNull()
    expect(decisionSummary(definition, 99)).toBeNull()
  })
})

describe('blockLabel', () => {
  const blocks = findBlocks(definition)
  const region = blocks.find((b) => b.region !== null)!
  const titles = new Map([[6, 'After the check']])

  it('names a paired region by its stored name and says what its split decides beside it', () => {
    expect(blockLabel(region, definition, titles, new Map([['pick_gw', 'Inspection']]))).toMatchObject({
      kind: 'region',
      name: 'Inspection',
    })
    const label = blockLabel(region, definition, titles)
    expect(label.decision).toBe('by item.inspection_type: lab | visual | none')
    expect(label).toMatchObject({ more: region.members.length - 1, tasks: 3, gateways: 2 })
  })

  it('names any other block by its entry: its name, then its title, then its id as a sentence', () => {
    const run = blocks.find((b) => b.region === null && b.entry === 6)
    const fake = { ...region, region: null, entry: 6 }
    expect(blockLabel(run ?? fake, definition, titles)).toMatchObject({ kind: 'block', name: 'After the check' })
    expect(blockLabel({ ...fake, entry: 2 }, definition, new Map()).name).toBe('Lab testing')
    expect(blockLabel({ ...fake, entry: 3 }, definition, new Map()).name).toBe('Visual check')
    expect(blockLabel({ ...fake, entry: 1 }, definition, new Map()).name).toBe(
      'by item.inspection_type: lab | visual | none',
    )
  })
})
