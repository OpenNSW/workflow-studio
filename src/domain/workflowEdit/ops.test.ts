import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import type { NodePosition } from '@/domain/editorMeta'
import {
  addNode,
  connect,
  deleteEdge,
  deleteNode,
  mappingRows,
  moveNode,
  moveOutEdge,
  renameEdge,
  renameNode,
  setEdgeCondition,
  setMapping,
  setNodeText,
  setWorkflowName,
  type EditOutcome,
} from '@/domain/workflowEdit/ops'
import type { EditorState } from '@/domain/workflowEdit/state'

const definition: WorkflowDefinition = {
  id: 'w',
  name: 'Flow',
  version: 3,
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'work', type: 'TASK', name: 'Work', task_template_id: 'tt', input_mapping: { 'a?': 'x', b: 'y' } },
    { id: 'gate', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' },
    { id: 'end', type: 'END' },
    { id: 'end', type: 'END', name: 'repeat' },
  ],
  edges: [
    { id: 'e1', source_id: 'start', target_id: 'work' },
    { id: 'e2', source_id: 'work', target_id: 'gate', condition: 'x == 1' },
    { id: 'e3', source_id: 'gate', target_id: 'end', condition: 'a' },
    { id: 'e4', source_id: 'work', target_id: 'end' },
    { id: 'e5', source_id: 'gate', target_id: 'start' },
    { id: 'e6', source_id: 'gate', target_id: 'work' },
  ],
}

const positions = new Map<string, NodePosition>([
  ['start', { x: 0, y: 0 }],
  ['work', { x: 100, y: 0, extra: { pinned: true } }],
  ['gate', { x: 200, y: 0 }],
  ['end', { x: 300, y: 0 }],
])
const state: EditorState = { definition, positions }

function ok(outcome: EditOutcome) {
  if (!outcome.ok) throw new Error(`refused: ${outcome.refusal.code}`)
  return outcome
}

function refusal(outcome: EditOutcome) {
  if (outcome.ok) throw new Error('expected a refusal')
  return outcome.refusal
}

describe('addNode', () => {
  it('appends a node at a rounded centre and selects it', () => {
    const out = ok(addNode(state, { type: 'TASK', taskTemplateId: 'tt2' }, { x: 10.4, y: 20.6 }))
    expect(out.state.definition.nodes.at(-1)).toEqual({ id: 'task_1', type: 'TASK', task_template_id: 'tt2' })
    expect(out.state.positions.get('task_1')).toEqual({ x: 10, y: 21 })
    expect(out.selection).toEqual({ element: 'node', index: 5, id: 'task_1' })
    expect(out.state.definition.nodes[0]).toBe(definition.nodes[0])
  })
})

describe('deleteNode', () => {
  it('keeps the edges and the position of a repeated id for the node that stays', () => {
    const out = ok(deleteNode(state, 4))
    expect(out.state.definition.edges).toBe(definition.edges)
    expect(out.state.positions).toBe(positions)
    expect(out.state.definition.nodes).toHaveLength(4)
  })

  it('removes the edges that name the node, and its position, when no other node has its id', () => {
    const out = ok(deleteNode(state, 2))
    expect(out.state.definition.edges.map((e) => e.id)).toEqual(['e1', 'e4'])
    expect(out.state.positions.has('gate')).toBe(false)
    expect(out.selection).toBeNull()
  })

  it('refuses a node that is not there', () => {
    expect(refusal(deleteNode(state, 9)).code).toBe('no_such_element')
  })
})

describe('connect and deleteEdge', () => {
  it('appends an edge with the next free id and selects it', () => {
    const out = ok(connect(state, 0, 'end'))
    expect(out.state.definition.edges.at(-1)).toEqual({ id: 'e7', source_id: 'start', target_id: 'end' })
    expect(out.selection).toEqual({ element: 'edge', index: 6, id: 'e7' })
  })

  it('refuses a source with no id, an empty target and a missing source', () => {
    const blank: EditorState = {
      ...state,
      definition: { ...definition, nodes: [{ id: '', type: 'TASK' }, ...definition.nodes] },
    }
    expect(refusal(connect(blank, 0, 'end')).code).toBe('unknown_node')
    expect(refusal(connect(state, 0, '')).field).toBe('edge_target')
    expect(refusal(connect(state, 99, 'end')).code).toBe('no_such_element')
  })

  it('deletes an edge by index and refuses one that is not there', () => {
    expect(ok(deleteEdge(state, 0)).state.definition.edges[0].id).toBe('e2')
    expect(refusal(deleteEdge(state, 99)).code).toBe('no_such_element')
  })
})

describe('renameNode', () => {
  it('renames only the later node of a repeated id, and leaves edges and positions alone', () => {
    const out = ok(renameNode(state, 4, 'end_2'))
    expect(out.state.definition.nodes[4].id).toBe('end_2')
    expect(out.state.definition.edges).toBe(definition.edges)
    expect(out.state.positions).toBe(positions)
  })

  it('moves the position entry in place, keeping its extra members', () => {
    const out = ok(renameNode(state, 1, 'job'))
    expect([...out.state.positions.keys()]).toEqual(['start', 'job', 'gate', 'end'])
    expect(out.state.positions.get('job')?.extra).toEqual({ pinned: true })
  })

  it('does not let a leftover layout entry under the new id replace the renamed node’s position', () => {
    const stale: EditorState = {
      ...state,
      positions: new Map([['gone', { x: 999, y: 999 }], ...positions]),
    }
    const out = ok(renameNode(stale, 1, 'gone'))
    expect(out.state.positions.get('gone')).toEqual({ x: 100, y: 0, extra: { pinned: true } })
    expect(out.state.positions.size).toBe(positions.size)
  })

  it('returns the same state when the id does not change, and refuses a missing node', () => {
    expect(ok(renameNode(state, 1, 'work')).state).toBe(state)
    expect(refusal(renameNode(state, 99, 'x')).code).toBe('no_such_element')
  })
})

describe('renameEdge', () => {
  it('renames an edge, refuses a repeated or empty id and a missing edge', () => {
    expect(ok(renameEdge(state, 0, 'first')).state.definition.edges[0].id).toBe('first')
    expect(refusal(renameEdge(state, 0, 'e2')).code).toBe('duplicate_id')
    expect(refusal(renameEdge(state, 0, '')).code).toBe('empty_id')
    expect(refusal(renameEdge(state, 99, 'x')).code).toBe('no_such_element')
  })
})

describe('setNodeText', () => {
  it('sets a member in place, appends one that is missing and removes one set to ""', () => {
    const named = ok(setNodeText(state, 1, 'name', 'Job')).state.definition.nodes[1]
    expect(Object.keys(named)).toEqual(Object.keys(definition.nodes[1]))
    expect(named.name).toBe('Job')
    const added = ok(setNodeText(state, 0, 'name', 'Begin')).state.definition.nodes[0]
    expect(Object.keys(added)).toEqual(['id', 'type', 'name'])
    const removed = ok(setNodeText(state, 1, 'name', '')).state.definition.nodes[1]
    expect('name' in removed).toBe(false)
  })

  it('changes nothing when the text is the same, or "" for a member that is missing', () => {
    expect(ok(setNodeText(state, 1, 'name', 'Work')).state).toBe(state)
    expect(ok(setNodeText(state, 0, 'name', '')).state).toBe(state)
  })

  it('leaves a member that is not text alone when given ""', () => {
    const odd: EditorState = {
      ...state,
      definition: { ...definition, nodes: [{ id: 'a', type: 'TASK', task_template_id: null }] },
    }
    expect(ok(setNodeText(odd, 0, 'task_template_id', '')).state).toBe(odd)
  })

  it('refuses a node that is not there', () => {
    expect(refusal(setNodeText(state, 99, 'name', 'x')).code).toBe('no_such_element')
  })
})

describe('mappingRows and setMapping', () => {
  it('reads rows in order, none for a missing member, and why a mapping is not editable', () => {
    expect(mappingRows(definition.nodes[1], 'input_mapping')).toEqual([
      { key: 'a?', value: 'x' },
      { key: 'b', value: 'y' },
    ])
    expect(mappingRows(definition.nodes[0], 'input_mapping')).toEqual([])
    expect(mappingRows({ id: 'n', type: 'TASK', input_mapping: { a: 1 } }, 'input_mapping')).toEqual({
      notEditable: 'values must be strings',
    })
    expect(mappingRows({ id: 'n', type: 'TASK', input_mapping: [] }, 'input_mapping')).toHaveProperty('notEditable')
  })

  it('rebuilds the mapping in row order with keys as typed', () => {
    const out = ok(
      setMapping(state, 1, 'input_mapping', [
        { key: 'b', value: 'y' },
        { key: 'c?!', value: 'z' },
      ]),
    )
    expect(Object.entries(out.state.definition.nodes[1].input_mapping as object)).toEqual([
      ['b', 'y'],
      ['c?!', 'z'],
    ])
  })

  it('appends a member the node lacked, and writes {} for an emptied one only', () => {
    const added = ok(setMapping(state, 0, 'output_mapping', [{ key: 'k', value: 'v' }])).state.definition.nodes[0]
    expect(Object.keys(added)).toEqual(['id', 'type', 'output_mapping'])
    expect(ok(setMapping(state, 0, 'output_mapping', [])).state).toBe(state)
    const emptied = ok(setMapping(state, 1, 'input_mapping', [])).state.definition.nodes[1]
    expect(emptied.input_mapping).toEqual({})
  })

  it('refuses an empty, repeated or all-digit key, and a mapping that is not strings', () => {
    expect(refusal(setMapping(state, 1, 'input_mapping', [{ key: '', value: 'v' }])).code).toBe('empty_key')
    expect(
      refusal(
        setMapping(state, 1, 'input_mapping', [
          { key: 'a', value: '1' },
          { key: 'a', value: '2' },
        ]),
      ).code,
    ).toBe('duplicate_key')
    expect(refusal(setMapping(state, 1, 'input_mapping', [{ key: '12', value: 'v' }])).code).toBe('index_key')
    const odd: EditorState = {
      ...state,
      definition: { ...definition, nodes: [{ id: 'n', type: 'TASK', input_mapping: { a: 1 } }] },
    }
    expect(refusal(setMapping(odd, 0, 'input_mapping', [{ key: 'a', value: 'v' }])).code).toBe('not_a_string_map')
    expect(refusal(setMapping(state, 99, 'input_mapping', [])).code).toBe('no_such_element')
  })

  it('changes nothing when the rows are the ones the node has', () => {
    const rows = mappingRows(definition.nodes[1], 'input_mapping')
    if (!Array.isArray(rows)) throw new Error('rows')
    expect(ok(setMapping(state, 1, 'input_mapping', rows)).state).toBe(state)
  })
})

describe('setEdgeCondition', () => {
  it('sets, appends and removes a condition', () => {
    expect(ok(setEdgeCondition(state, 1, 'y')).state.definition.edges[1].condition).toBe('y')
    expect(Object.keys(ok(setEdgeCondition(state, 0, 'y')).state.definition.edges[0])).toEqual([
      'id',
      'source_id',
      'target_id',
      'condition',
    ])
    expect('condition' in ok(setEdgeCondition(state, 1, '')).state.definition.edges[1]).toBe(false)
    expect(ok(setEdgeCondition(state, 0, '')).state).toBe(state)
    expect(refusal(setEdgeCondition(state, 99, 'x')).code).toBe('no_such_element')
  })
})

describe('moveOutEdge', () => {
  it('swaps with the neighbour among the source’s out-edges, which need not be adjacent', () => {
    const out = ok(moveOutEdge(state, 4, 1))
    expect(out.state.definition.edges.map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e4', 'e6', 'e5'])
    expect(out.selection).toEqual({ element: 'edge', index: 5, id: 'e5' })
  })

  it('changes nothing at either end of the out-edges', () => {
    expect(ok(moveOutEdge(state, 2, -1)).state).toBe(state)
    expect(ok(moveOutEdge(state, 5, 1)).state).toBe(state)
  })

  it('refuses an edge out of a TASK, and a missing edge', () => {
    expect(refusal(moveOutEdge(state, 1, 1)).code).toBe('not_a_split')
    expect(refusal(moveOutEdge(state, 99, 1)).code).toBe('no_such_element')
  })
})

describe('setWorkflowName', () => {
  it('sets and removes the name, keeping other members, and is a no-op for the same name', () => {
    const named = ok(setWorkflowName(state, 'Other')).state.definition
    expect(Object.keys(named)).toEqual(Object.keys(definition))
    expect(named.name).toBe('Other')
    expect('name' in ok(setWorkflowName(state, '')).state.definition).toBe(false)
    expect(ok(setWorkflowName(state, 'Flow')).state).toBe(state)
  })
})

describe('moveNode', () => {
  it('rounds the centre and keeps the position’s extra members', () => {
    const out = ok(moveNode(state, 1, { x: 150.5, y: -0.4 }))
    expect(out.state.positions.get('work')).toEqual({ x: 151, y: 0, extra: { pinned: true } })
    expect(Object.is(out.state.positions.get('work')?.y, -0)).toBe(false)
  })

  it('changes nothing for the same centre, a node with no id or a missing node', () => {
    expect(ok(moveNode(state, 1, { x: 100, y: 0 })).state).toBe(state)
    const blank: EditorState = { ...state, definition: { ...definition, nodes: [{ id: '', type: 'TASK' }] } }
    expect(ok(moveNode(blank, 0, { x: 5, y: 5 })).state).toBe(blank)
    expect(refusal(moveNode(state, 99, { x: 1, y: 1 })).code).toBe('no_such_element')
  })
})
