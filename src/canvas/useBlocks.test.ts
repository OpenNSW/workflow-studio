import { afterEach, describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { readView, writeView } from '@/app/collapsedRegions'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { VIEW_BUDGET, visibleCount } from '@/domain/workflowBlocks'
import { blockPanel, useBlocks } from '@/canvas/useBlocks'

const ROOT = '/ws'
const PATH = 'b/w.json'

afterEach(() => localStorage.clear())

/** start → s1 → a → j1 → s2 → b → j2 → end, two batch regions; s1 is named "First". */
const small: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 's1', type: 'GATEWAY', gateway_type: 'BATCH_SPLIT', name: 'First' },
    { id: 'a', type: 'TASK' },
    { id: 'j1', type: 'GATEWAY', gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 's1' } },
    { id: 's2', type: 'GATEWAY', gateway_type: 'BATCH_SPLIT' },
    { id: 'b', type: 'TASK' },
    { id: 'j2', type: 'GATEWAY', gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 's2' } },
    { id: 'end', type: 'END' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 's1' },
    { id: 'e1', source_id: 's1', target_id: 'a' },
    { id: 'e2', source_id: 'a', target_id: 'j1' },
    { id: 'e3', source_id: 'j1', target_id: 's2' },
    { id: 'e4', source_id: 's2', target_id: 'b' },
    { id: 'e5', source_id: 'b', target_id: 'j2' },
    { id: 'e6', source_id: 'j2', target_id: 'end' },
  ],
}

/** 30 tasks in a row after an exclusive split of 6 branches: over the budget. */
function large(): WorkflowDefinition {
  const nodes: WorkflowDefinition['nodes'] = [
    { id: 'start', type: 'START' },
    { id: 's', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' },
    { id: 'j', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_JOIN' },
  ]
  const edges: WorkflowDefinition['edges'] = [{ id: 'e', source_id: 'start', target_id: 's' }]
  for (let b = 0; b < 6; b++) {
    nodes.push({ id: `b${b}`, type: 'TASK' })
    edges.push(
      { id: `sb${b}`, source_id: 's', target_id: `b${b}` },
      { id: `bj${b}`, source_id: `b${b}`, target_id: 'j' },
    )
  }
  let prev = 'j'
  for (let i = 0; i < 30; i++) {
    nodes.push({ id: `t${i}`, type: 'TASK' })
    edges.push({ id: `c${i}`, source_id: prev, target_id: `t${i}` })
    prev = `t${i}`
  }
  nodes.push({ id: 'end', type: 'END' })
  edges.push({ id: 'last', source_id: prev, target_id: 'end' })
  return { id: 'big', nodes, edges }
}

const setup = (definition: WorkflowDefinition, names?: ReadonlyMap<string, string>, path = PATH) =>
  renderHook(() => useBlocks(definition, ROOT, path, new Map(), names)).result

describe('useBlocks', () => {
  it('opens a small workflow fully expanded and stores nothing', () => {
    const result = setup(small)
    expect(result.current.collapsed.size).toBe(0)
    expect(result.current.atOverview).toBe(true)
    expect(result.current.overviewMembers).toEqual([])
    expect(readView(ROOT, PATH)).toBeNull()
  })

  it('opens a large workflow as an overview within the budget, without storing it', () => {
    const d = large()
    const result = setup(d)
    expect(result.current.collapsed.size).toBeGreaterThan(0)
    expect(visibleCount(result.current.blocks, result.current.collapsed, d.nodes.length)).toBeLessThanOrEqual(
      VIEW_BUDGET,
    )
    expect(result.current.collapse.regions.length).toBe(result.current.collapse.collapsed.size)
    expect(readView(ROOT, PATH)).toBeNull()
  })

  it('a stored choice wins over the overview, and an unknown stored key is ignored', () => {
    writeView(ROOT, PATH, new Set(['nope']))
    const result = setup(large())
    expect(result.current.collapsed.size).toBe(0)
    expect(result.current.atOverview).toBe(false)
  })

  it('labels each region by its split and each drawn box by its entry', () => {
    const result = setup(small, new Map([['s2', 'Second']]))
    expect(result.current.labels.get(1)).toMatchObject({ name: 'First', kind: 'region', tasks: 1, gateways: 2 })
    expect(result.current.labels.get(4)).toMatchObject({ name: 'Second' })
  })

  it('collapses and expands a region by its split id, and collapses every region at once', () => {
    const result = setup(small)
    const first = result.current.blocks.find((b) => b.key === 's1')!
    act(() => result.current.toggle(first.id))
    expect([...readView(ROOT, PATH)!]).toEqual(['s1'])
    expect(result.current.collapse).toEqual({
      regions: [{ split: 1, members: first.members, parent: null }],
      collapsed: new Set([1]),
    })
    act(() => result.current.toggle(first.id))
    expect(readView(ROOT, PATH)).toEqual(new Set())
    act(() => result.current.collapseRegions())
    expect([...readView(ROOT, PATH)!].sort()).toEqual(['s1', 's2'])
    act(() => result.current.expandAll())
    expect(result.current.collapsed.size).toBe(0)
    expect(result.current.atOverview).toBe(false)
  })

  it('goes back to the overview, forgetting the choice', () => {
    const result = setup(large())
    const before = [...result.current.collapsed]
    act(() => result.current.expandAll())
    expect(result.current.collapsed.size).toBe(0)
    act(() => result.current.overview())
    expect([...result.current.collapsed]).toEqual(before)
    expect(result.current.atOverview).toBe(true)
    expect(readView(ROOT, PATH)).toBeNull()
  })

  it('reveals a node hidden in a box, and offers the box for it in the inspector', () => {
    const d = large()
    const result = setup(d)
    const hidden = result.current.collapse.regions[0].members.find(
      (m) => m !== result.current.collapse.regions[0].split,
    )!
    const box = result.current.blockAt(hidden)!
    expect(result.current.collapsed.has(box.id)).toBe(true)
    const panel = blockPanel(result.current, hidden, new Map([[hidden, 'Hidden one']]), () => {})!
    expect(panel).toMatchObject({ collapsed: true, starts: false })
    expect(panel.inside).toContain('Hidden one')
    act(() => result.current.reveal(hidden))
    expect(result.current.collapse.regions.some((r) => r.members.includes(hidden))).toBe(false)
  })

  it('offers the region a split starts, and nothing for a node that starts no block', () => {
    const result = setup(small)
    const toggled: number[] = []
    const panel = blockPanel(result.current, 1, new Map(), (b) => toggled.push(b))!
    expect(panel).toMatchObject({ name: 'First', kind: 'region', collapsed: false, starts: true })
    panel.onToggle()
    expect(toggled).toEqual([result.current.blocks.find((b) => b.key === 's1')!.id])
    expect(blockPanel(result.current, 0, new Map(), () => {})).toBeNull()
  })

  it('keeps the overview picked at open while the workflow changes', () => {
    const d = large()
    const { result, rerender } = renderHook(({ def }) => useBlocks(def, ROOT, PATH, new Map(), undefined), {
      initialProps: { def: d },
    })
    const keys = result.current.blocks.filter((b) => result.current.collapsed.has(b.id)).map((b) => b.key)
    rerender({ def: { ...d, edges: [...d.edges] } })
    expect(result.current.blocks.filter((b) => result.current.collapsed.has(b.id)).map((b) => b.key)).toEqual(keys)
  })
})
