import { describe, expect, it } from 'vitest'
import type { StaticRow } from '@/domain/render/staticData'
import { previewDownload, previewSearchServices, previewUpload, staticDataService } from '@/templates/formServices'

const ROWS: StaticRow[] = [
  { const: 'LK', title: 'Sri Lanka', parents: ['asia'], code: '144' },
  { const: 'IN', title: 'India', parents: ['asia'] },
  { const: 'FR', title: 'France', parents: ['europe'] },
]
const lookup = (id: string) => (id === 'countries' ? ROWS : null)
const signal = new AbortController().signal
const service = staticDataService(lookup)
const names = async (query: string, params: Record<string, unknown>) =>
  (await service.search({ query, signal, params })).options.map((o) => o.name)

describe('staticDataService', () => {
  it('offers every row for an empty query, as options named by title', async () => {
    const { options } = await service.search({ query: '', signal, params: { id: 'countries' } })
    expect(options[0]).toMatchObject({ id: 'LK', name: 'Sri Lanka', code: '144' })
    expect(options).toHaveLength(3)
  })

  it('matches a query against the title and const, or the search keys given, ignoring case', async () => {
    expect(await names('fr', { id: 'countries' })).toEqual(['France'])
    expect(await names('in', { id: 'countries' })).toEqual(['India'])
    expect(await names('144', { id: 'countries', searchKeys: ['code'] })).toEqual(['Sri Lanka'])
  })

  it('keeps the rows under a parent', async () => {
    expect(await names('', { id: 'countries', parent: 'asia' })).toEqual(['Sri Lanka', 'India'])
    expect(await names('', { id: 'countries', parent: '' })).toHaveLength(3)
  })

  it('resolves a stored value to its row', async () => {
    await expect(service.resolve?.('FR', { id: 'countries' })).resolves.toMatchObject({ name: 'France' })
    await expect(service.resolve?.('XX', { id: 'countries' })).resolves.toBeUndefined()
  })

  it('rejects a field with no id, or an id the bundle doesn’t have', async () => {
    await expect(service.search({ query: '', signal, params: {} })).rejects.toThrow(/params.id/)
    await expect(service.search({ query: '', signal, params: { id: 'nope' } })).rejects.toThrow(/No static data nope/)
    await expect(service.resolve?.('LK', { id: 'nope' })).rejects.toThrow(/No static data/)
  })
})

describe('previewSearchServices', () => {
  it('registers static-data only when the workspace is known', () => {
    expect(Object.keys(previewSearchServices(lookup))).toEqual(['static-data'])
    expect(previewSearchServices(undefined)).toEqual({})
  })
})

describe('preview files', () => {
  it('takes a file by name without storing it, and has nothing to download', async () => {
    await expect(previewUpload(new File(['x'], 'invoice.pdf'))).resolves.toEqual({
      key: 'preview:invoice.pdf',
      name: 'invoice.pdf',
    })
    await expect(previewDownload()).rejects.toThrow(/no files/)
  })
})
