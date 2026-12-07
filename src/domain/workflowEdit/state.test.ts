import { describe, expect, it } from 'vitest'
import type { Artifact, WorkflowDefinition } from '@/domain/artifacts/types'
import type { NodePosition } from '@/domain/editorMeta'
import type { Workspace } from '@/domain/workspace'
import {
  fillPositions,
  isDirty,
  layoutPartNeeded,
  previewWorkspace,
  samePositions,
  selectionForPointer,
  structureKey,
  type EditorState,
} from '@/domain/workflowEdit/state'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'a', type: 'START' },
    { id: 'b', type: 'END' },
  ],
  edges: [{ id: 'e1', source_id: 'a', target_id: 'b' }],
}
const positions = new Map<string, NodePosition>([
  ['a', { x: 0, y: 0 }],
  ['b', { x: 10, y: 0 }],
])
const saved: EditorState = { definition, positions }

describe('samePositions', () => {
  it('compares centres and extra members', () => {
    expect(samePositions(positions, new Map(positions))).toBe(true)
    expect(samePositions(positions, new Map([...positions, ['c', { x: 1, y: 1 }]]))).toBe(false)
    expect(samePositions(positions, new Map([...positions, ['b', { x: 11, y: 0 }]]))).toBe(false)
    expect(samePositions(positions, new Map([...positions, ['b', { x: 10, y: 0, extra: { k: 1 } }]]))).toBe(false)
    expect(samePositions(positions, new Map([...positions, ['z', { x: 10, y: 0 }]]))).toBe(false)
  })
})

describe('dirty and layout part', () => {
  it('is clean for equal values and dirty for a changed definition or position', () => {
    const copy: EditorState = { definition: structuredClone(definition), positions: new Map(positions) }
    expect(isDirty(copy, saved)).toBe(false)
    expect(isDirty({ ...copy, definition: { ...definition, name: 'x' } }, saved)).toBe(true)
    expect(isDirty({ ...copy, positions: new Map([...positions, ['a', { x: 1, y: 0 }]]) }, saved)).toBe(true)
  })

  it('needs the layout for a move or a structure change, not for a property edit', () => {
    expect(layoutPartNeeded({ ...saved, definition: { ...definition, name: 'x' } }, saved)).toBe(false)
    expect(layoutPartNeeded({ ...saved, positions: new Map([...positions, ['a', { x: 1, y: 0 }]]) }, saved)).toBe(true)
    const wired = { ...definition, edges: [...definition.edges, { id: 'e2', source_id: 'b', target_id: 'a' }] }
    expect(layoutPartNeeded({ ...saved, definition: wired }, saved)).toBe(true)
    expect(structureKey(definition)).not.toBe(structureKey(wired))
  })
})

describe('fillPositions', () => {
  it('keeps stored entries that no node centre names', () => {
    const filled = fillPositions(new Map([['gone', { x: 1, y: 1 }]]), new Map([['a', { x: 2, y: 2 }]]))
    expect([...filled.keys()]).toEqual(['gone', 'a'])
  })
})

describe('selectionForPointer', () => {
  it('maps a pointer to the entry it is in and gives the id "" for a non-string id', () => {
    expect(selectionForPointer(definition, '/edges/0')).toEqual({ element: 'edge', index: 0, id: 'e1' })
    const odd = { ...definition, nodes: [{ id: 5 as unknown as string, type: 'START' }] }
    expect(selectionForPointer(odd, '/nodes/0/id')).toEqual({ element: 'node', index: 0, id: '' })
    expect(selectionForPointer(definition, '/nodes/x/id')).toBeNull()
  })
})

describe('previewWorkspace', () => {
  const artifact: Artifact = {
    ref: { bundle: 'b', kind: 'workflow', id: 'w', version: '' },
    path: 'b/w.json',
    rowPath: 'w.json',
    model: { kind: 'workflow', value: definition },
    loadError: null,
    warnings: [],
    problems: [],
    source: { text: '{}', etag: '"e"' },
  }
  const other: Artifact = { ...artifact, ref: { ...artifact.ref, id: 'o' }, path: 'b/o.json' }
  const ws = {
    bundles: [
      {
        name: 'b',
        manifestPath: 'b/manifest.json',
        manifestError: null,
        manifestSource: null,
        artifacts: [artifact, other],
      },
    ],
  } as unknown as Workspace

  it('swaps in the edited value for that workflow only, keeping its source', () => {
    const edited = { ...definition, name: 'Edited' }
    const preview = previewWorkspace(ws, artifact.ref, edited)
    const [first, second] = preview.bundles[0].artifacts
    expect(first.model).toEqual({ kind: 'workflow', value: edited })
    expect(first.source).toBe(artifact.source)
    expect(second).toBe(other)
    expect(ws.bundles[0].artifacts[0]).toBe(artifact)
  })

  it('returns the workspace for an artifact that is not a loaded workflow', () => {
    expect(previewWorkspace(ws, { ...artifact.ref, id: 'missing' }, definition)).toBe(ws)
  })
})
