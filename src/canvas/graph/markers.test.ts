import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import type { Problem } from '@/domain/validation/problem'
import type { BehindSummary } from '@/domain/validation/validate'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { canvasMarkers, countsText, rollUpMarkers } from '@/canvas/graph/markers'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'a', type: 'START' },
    { id: 'b', type: 'TASK', task_template_id: 't' },
    { id: 'c', type: 'END' },
    { id: 'b', type: 'END' },
  ],
  edges: [
    { id: 'e0', source_id: 'a', target_id: 'b' },
    { id: 'e1', source_id: 'b', target_id: 'nope' },
  ],
}
const graph = buildWorkflowGraph(definition)

const problem = (over: Partial<Problem>): Problem => ({
  severity: 'error',
  code: 'no_start',
  message: 'm',
  artifact: { bundle: 'b', kind: 'workflow', id: 'w', version: '' },
  path: 'b/w.json',
  pointer: '',
  source: { repo: 'core', file: 'f', symbol: 's' },
  ...over,
})

describe('countsText', () => {
  it('says errors and warnings with their plurals', () => {
    expect(countsText(1, 0)).toBe('1 error')
    expect(countsText(0, 2)).toBe('2 warnings')
    expect(countsText(2, 1)).toBe('2 errors and 1 warning')
  })
})

describe('canvasMarkers', () => {
  it('marks a node, an edge and a dangling edge, counting each severity', () => {
    const markers = canvasMarkers(
      graph,
      [
        problem({ nodeIndex: 1, message: 'one' }),
        problem({ nodeIndex: 1, severity: 'warning', message: 'two' }),
        problem({ edgeIndex: 0, message: 'three' }),
        problem({ edgeIndex: 1, message: 'four' }),
      ],
      new Map(),
    )
    expect(markers.get('n1')).toEqual({ severity: 'error', errors: 1, warnings: 1, description: 'one; two' })
    expect(markers.get('e0')?.description).toBe('three')
    expect(markers.get('e1')?.description).toBe('four')
  })

  it('leaves out a problem whose element is not drawn, and one with no element', () => {
    const markers = canvasMarkers(
      graph,
      [problem({ nodeIndex: 3 }), problem({ edgeIndex: 9 }), problem({ pointer: '/name' })],
      new Map(),
    )
    expect(markers.size).toBe(0)
  })

  it('adds what lies behind a TASK node, as a line for each part', () => {
    const behind: BehindSummary = {
      errors: 1,
      warnings: 2,
      parts: [
        {
          role: 'task_template',
          ref: { bundle: 'b', kind: 'task_template', id: 'tt', version: '' },
          errors: 1,
          warnings: 0,
        },
        {
          role: 'step_template',
          ref: { bundle: 'b', kind: 'subtask_template', id: 'st', version: '' },
          errors: 0,
          warnings: 2,
        },
      ],
    }
    const marker = canvasMarkers(graph, [problem({ nodeIndex: 1, message: 'own' })], new Map([[1, behind]])).get('n1')
    expect(marker).toMatchObject({ severity: 'error', errors: 2, warnings: 2 })
    expect(marker?.description).toBe('own; task template `tt` has 1 error; step template `st` has 2 warnings')
  })

  it('marks a node with only warnings behind it as a warning', () => {
    const behind: BehindSummary = { errors: 0, warnings: 1, parts: [] }
    expect(canvasMarkers(graph, [], new Map([[1, behind]])).get('n1')?.severity).toBe('warning')
  })
})

describe('rollUpMarkers', () => {
  const nodes: WorkflowDefinition['nodes'] = [
    { id: 'split', type: 'GATEWAY', gateway_type: 'BATCH_SPLIT' },
    { id: 'in1', type: 'TASK', task_template_id: 't' },
    { id: 'in2', type: 'TASK', task_template_id: 't' },
    { id: 'join', type: 'GATEWAY', gateway_type: 'BATCH_JOIN' },
  ]
  const g = buildWorkflowGraph({
    id: 'w',
    nodes,
    edges: [
      { id: 'a', source_id: 'split', target_id: 'in1' },
      { id: 'b', source_id: 'in1', target_id: 'in2' },
      { id: 'c', source_id: 'in2', target_id: 'join' },
    ],
  })
  const collapsed = layoutWorkflow(g, new Map(), {
    regions: [{ split: 0, join: 3, members: [1, 2], parent: null } as never],
    collapsed: new Set([0]),
  })

  it('returns the markers as they are without a collapsed region', () => {
    const markers = new Map([['n1' as const, { severity: 'error' as const, errors: 1, warnings: 0, description: 'd' }]])
    expect(rollUpMarkers(markers, g, layoutWorkflow(g))).toBe(markers)
  })

  it('moves the markers of hidden nodes and edges onto the region box with their sum', () => {
    const e = (errors: number, warnings: number) => ({ severity: 'error' as const, errors, warnings, description: 'd' })
    const rolled = rollUpMarkers(
      new Map([
        ['n1' as const, e(2, 0)],
        ['n2' as const, e(1, 1)],
        ['e1' as const, e(1, 0)],
        ['n3' as const, e(1, 0)],
      ]),
      g,
      collapsed,
    )
    expect([...rolled.keys()].sort()).toEqual(['n3', 'r0'])
    expect(rolled.get('r0')).toMatchObject({ errors: 4, warnings: 1 })
    expect(rolled.get('r0')?.description).toBe('4 errors and 1 warning inside this region')
  })
})
