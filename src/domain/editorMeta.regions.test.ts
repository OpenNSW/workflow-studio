// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { parseEditorMeta, serializeEditorMeta } from '@/domain/editorMeta'

const SCHEMA = 'workflow-studio/layout@1'
const text = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`

describe('the regions member of a layout', () => {
  it('reads entries by split, keeping unknown entry members', () => {
    const meta = parseEditorMeta(text({ schema: SCHEMA, nodes: [], regions: [{ split: 's', name: 'S', note: 1 }] }))
    expect(meta?.regions?.get('s')).toEqual({ name: 'S', extra: { note: 1 } })
    expect(meta?.extra).toBeUndefined()
  })

  it('keeps entries it cannot model, and a repeated split, as they were', () => {
    const regions = [
      { split: 's', name: 'A' },
      { split: 's', name: 'B' },
      7,
      { split: 't', name: '' },
      { split: 1, name: 'x' },
    ]
    const meta = parseEditorMeta(text({ schema: SCHEMA, nodes: [], regions }))
    expect(meta?.regions?.size).toBe(1)
    expect(meta?.unmodelledRegions).toEqual(regions.slice(1))
  })

  it('writes modelled entries for known node ids only, sorted, then the unmodelled ones', () => {
    const source = text({
      schema: SCHEMA,
      nodes: [],
      regions: [{ split: 'b', name: 'B' }, { split: 'gone', name: 'G' }, { split: 'a', name: 'A' }, 3],
    })
    const written = serializeEditorMeta(parseEditorMeta(source)!, ['a', 'b'])
    expect((JSON.parse(written) as { regions: unknown }).regions).toEqual([
      { split: 'a', name: 'A' },
      { split: 'b', name: 'B' },
      3,
    ])
  })

  it('leaves regions out when no region is named', () => {
    const meta = parseEditorMeta(text({ schema: SCHEMA, nodes: [] }))!
    meta.regions = new Map([['gone', { name: 'G' }]])
    expect(serializeEditorMeta(meta, ['a'])).toBe(text({ schema: SCHEMA, nodes: [] }))
  })

  it('treats a regions member that is not a list as read-only and unknown', () => {
    const meta = parseEditorMeta(text({ schema: SCHEMA, regions: 'x' }))
    expect(meta?.regionsReadOnly).toBe(true)
    expect(meta?.extra).toEqual({ regions: 'x' })
    expect(parseEditorMeta(text({ schema: SCHEMA, regions: null }))?.regionsReadOnly).toBe(true)
  })

  it('sorts regions among the other members by name', () => {
    const source = text({ schema: SCHEMA, level: 'macro', nodes: [], b: 1, regions: [{ split: 'a', name: 'A' }], z: 2 })
    expect(serializeEditorMeta(parseEditorMeta(source)!, ['a'])).toBe(source)
  })
})
