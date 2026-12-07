import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { firstSearchValue, staticDataLookup, staticDataRows } from '@/domain/render/staticData'
import { openWorkspace } from '@/domain/workspace'

const manifest = (rows: Record<string, string>[]) => JSON.stringify({ artifacts: rows })

const workspace = () =>
  openWorkspace(
    createMemoryStore({
      'b/manifest.json': manifest([
        { id: 'countries', kind: 'static_data', version: '1', path: 'old.json' },
        { id: 'countries', kind: 'static_data', version: '', path: 'countries.json' },
        { id: 'empty', kind: 'static_data', version: '', path: 'empty.json' },
      ]),
      'b/old.json': JSON.stringify({ data: [{ const: 'OLD', title: 'Old' }] }),
      'b/countries.json': JSON.stringify({
        data: [{ const: 'LK', title: 'Sri Lanka', parents: ['asia'] }, { const: '', title: 'No code' }, 'stray'],
      }),
      'b/empty.json': JSON.stringify({ data: [] }),
    }),
  )

describe('staticDataRows', () => {
  it('reads the unversioned row, keeping only rows with a const and a title', async () => {
    const ws = await workspace()
    expect(staticDataRows(ws, 'b', 'countries')).toEqual([{ const: 'LK', title: 'Sri Lanka', parents: ['asia'] }])
    expect(staticDataRows(ws, 'b', 'empty')).toEqual([])
  })

  it('is null for an id or bundle the workspace doesn’t have', async () => {
    const ws = await workspace()
    expect(staticDataRows(ws, 'b', 'nope')).toBeNull()
    expect(staticDataRows(ws, 'other', 'countries')).toBeNull()
  })
})

describe('firstSearchValue', () => {
  it('is the first row of a static-data search, and nothing for other services', async () => {
    const lookup = staticDataLookup(await workspace(), 'b')
    expect(firstSearchValue(lookup, { service: 'static-data', params: { id: 'countries' } })).toBe('LK')
    expect(firstSearchValue(lookup, { service: 'static-data', params: { id: 'empty' } })).toBeUndefined()
    expect(firstSearchValue(lookup, { service: 'static-data', params: { id: 'nope' } })).toBeUndefined()
    expect(firstSearchValue(lookup, { service: 'static-data' })).toBeUndefined()
    expect(firstSearchValue(lookup, { service: 'cha', params: { id: 'countries' } })).toBeUndefined()
  })
})
