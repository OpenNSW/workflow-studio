import { isJsonObject } from '@/domain/artifacts/parse'
import type { JsonValue } from '@/domain/json/parse'
import type { Workspace } from '@/domain/workspace'

/** A row of a static data artifact as a search field offers it: its `const` is stored, its `title` shown. */
export interface StaticRow {
  const: string
  title: string
  parents?: string[]
  [extra: string]: JsonValue | undefined
}

/** Looks up the rows of the static data artifact with an id; null when there is none. */
export type StaticDataLookup = (id: string) => StaticRow[] | null

const isRow = (value: JsonValue): value is StaticRow & { [k: string]: JsonValue } =>
  isJsonObject(value) &&
  typeof value.const === 'string' &&
  value.const !== '' &&
  typeof value.title === 'string' &&
  value.title !== ''

/**
 * The rows of the static data artifact `id` in `bundle`, the unversioned row preferred, or null when the bundle has none
 * that loaded. Rows without a non-empty `const` and `title` are left out, as TNSW's static data API leaves them out.
 */
export function staticDataRows(ws: Workspace, bundle: string, id: string): StaticRow[] | null {
  const found = ws.bundles
    .find((b) => b.name === bundle)
    ?.artifacts.filter((a) => a.ref.kind === 'static_data' && a.ref.id === id && a.model?.kind === 'static_data')
  const artifact = found?.find((a) => a.ref.version === '') ?? found?.[0]
  if (artifact?.model?.kind !== 'static_data') return null
  const { data } = artifact.model.value
  return Array.isArray(data) ? data.filter(isRow) : []
}

/** The lookup over one bundle's static data. */
export function staticDataLookup(ws: Workspace, bundle: string): StaticDataLookup {
  return (id) => staticDataRows(ws, bundle, id)
}

/** The first row an `x-search` field over static data could pick, for sample data; undefined for any other service. */
export function firstSearchValue(lookup: StaticDataLookup, xSearch: { [k: string]: JsonValue }): string | undefined {
  if (xSearch.service !== 'static-data' || !isJsonObject(xSearch.params)) return undefined
  const { id } = xSearch.params
  if (typeof id !== 'string') return undefined
  return lookup(id)?.[0]?.const
}
