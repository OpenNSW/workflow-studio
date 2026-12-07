import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { readCollapsed, writeCollapsed } from '@/app/collapsedRegions'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { useRegions } from '@/canvas/useRegions'

/** start → s1 → a → j1 → s2 → b → j2 → end: two regions, a and b. */
const definition: WorkflowDefinition = {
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
const ROOT = '/ws'
const PATH = 'b/w.json'

const setup = (names?: ReadonlyMap<string, string>) =>
  renderHook(() => useRegions(definition, ROOT, PATH, names)).result

describe('useRegions', () => {
  it('finds the regions and labels each with its name and counts', () => {
    const result = setup(new Map([['s2', 'Second']]))
    expect(result.current.regions.map((r) => r.split)).toEqual([1, 4])
    expect(result.current.labels.get(1)).toEqual({ name: 'First', tasks: 1, gateways: 2 })
    expect(result.current.labels.get(4)?.name).toBe('Second')
    expect(result.current.collapsed.size).toBe(0)
  })

  it('reads this viewer’s stored collapsed set, and ignores an id that is no region', () => {
    writeCollapsed(ROOT, PATH, new Set(['s1', 'a', 'gone']))
    const result = setup()
    expect([...result.current.collapsed]).toEqual([1])
    expect([...result.current.collapse.collapsed]).toEqual([1])
  })

  it('toggles a region, collapses and expands all, and stores nothing but the set', () => {
    const result = setup()
    act(() => result.current.toggle(4))
    expect([...readCollapsed(ROOT, PATH)]).toEqual(['s2'])
    act(() => result.current.toggle(4))
    expect(readCollapsed(ROOT, PATH).size).toBe(0)
    act(() => result.current.collapseAll())
    expect([...readCollapsed(ROOT, PATH)].sort()).toEqual(['s1', 's2'])
    expect(result.current.collapsed.size).toBe(2)
    act(() => result.current.expandAll())
    expect(result.current.collapsed.size).toBe(0)
  })

  it('reveals a node by expanding the regions that hold it and no others', () => {
    const result = setup()
    act(() => result.current.collapseAll())
    act(() => result.current.reveal(2))
    expect([...result.current.collapsed]).toEqual([4])
    act(() => result.current.reveal(0))
    expect([...result.current.collapsed]).toEqual([4])
  })
})
