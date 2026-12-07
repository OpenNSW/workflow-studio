import type { SearchOption, SearchService, SearchServiceRegistry, UploadResponse } from '@opennsw/jsonforms-renderers'
import type { StaticDataLookup, StaticRow } from '@/domain/render/staticData'

const toOption = (row: StaticRow): SearchOption => ({ ...row, id: row.const, name: row.title })

function rowsFor(lookup: StaticDataLookup, params: Record<string, unknown> | undefined): StaticRow[] {
  const id = params?.id
  if (typeof id !== 'string') throw new Error('static-data search needs x-search.params.id (a string)')
  const rows = lookup(id)
  if (rows === null) throw new Error(`No static data ${id} in this bundle`)
  const parent = params?.parent
  return typeof parent === 'string' && parent !== '' ? rows.filter((r) => r.parents?.includes(parent)) : rows
}

/** The row keys a typed search matches: `x-search.params.searchKeys` when given, else the title and then the const. */
function keysOf(params: Record<string, unknown> | undefined): string[] {
  const keys = params?.searchKeys
  return Array.isArray(keys) && keys.every((k) => typeof k === 'string') ? keys : ['title', 'const']
}

/**
 * The `static-data` search service over the workspace's own static data artifacts, so a search field offers the rows
 * TNSW would serve. A typed query matches any of the search keys, ignoring case, and all matches come back at once.
 */
export function staticDataService(lookup: StaticDataLookup): SearchService {
  return {
    search: ({ query, params }) => {
      try {
        const rows = rowsFor(lookup, params)
        const q = query.trim().toLowerCase()
        const keys = keysOf(params)
        const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
        const hits = q === '' ? rows : rows.filter((row) => keys.some((k) => text(row[k]).toLowerCase().includes(q)))
        return Promise.resolve({ options: hits.map(toOption) })
      } catch (e) {
        return Promise.reject(e instanceof Error ? e : new Error(String(e)))
      }
    },
    resolve: (value, params) => {
      try {
        const match = rowsFor(lookup, params).find((row) => row.const === value)
        return Promise.resolve(match === undefined ? undefined : toOption(match))
      } catch (e) {
        return Promise.reject(e instanceof Error ? e : new Error(String(e)))
      }
    },
  }
}

/** The search services a preview offers: static data from the workspace; any other service isn't registered. */
export function previewSearchServices(lookup: StaticDataLookup | undefined): SearchServiceRegistry {
  return lookup === undefined ? {} : { 'static-data': staticDataService(lookup) }
}

/** Takes a file without reading or storing it: the field shows its name, and nothing leaves the page. */
export function previewUpload(file: File): Promise<UploadResponse> {
  return Promise.resolve({ key: `preview:${file.name}`, name: file.name })
}

/** A preview stores no files, so there is nothing to download. */
export function previewDownload(): Promise<never> {
  return Promise.reject(new Error('The preview keeps no files to download.'))
}
