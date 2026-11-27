import { isJsonObject, loadErrorFromParse } from '@/domain/artifacts/parse'
import type { LoadError } from '@/domain/artifacts/types'
import { parseJson, type JsonValue } from '@/domain/json/parse'

export interface ManifestRow {
  id: string
  kind: string
  /** Empty when the row has no version. */
  version: string
  path: string
}

export type ManifestEntry = { row: ManifestRow } | { error: LoadError; index: number }

function invalidRow(
  path: string,
  index: number,
  message: string,
  code: 'invalid_row' | 'duplicate_row' = 'invalid_row',
): ManifestEntry {
  return { error: { code, message: `${path}: artifacts[${index}]: ${message}` }, index }
}

function parseRow(path: string, item: JsonValue, index: number): ManifestEntry {
  if (!isJsonObject(item)) return invalidRow(path, index, 'must be an object')
  for (const field of ['id', 'kind', 'path'] as const) {
    const v = item[field]
    if (typeof v !== 'string' || v === '') return invalidRow(path, index, `"${field}" must be a non-empty string`)
  }
  const version = item.version
  if (version !== undefined && typeof version !== 'string') return invalidRow(path, index, '"version" must be a string')
  return {
    row: { id: item.id as string, kind: item.kind as string, version: version ?? '', path: item.path as string },
  }
}

/** Parses a bundle manifest; `path` names the file in error messages. */
export function parseManifest(
  text: string,
  path = 'manifest.json',
): { value: JsonValue; rows: ManifestEntry[] } | { error: LoadError } {
  const parsed = parseJson(text)
  if (!parsed.ok) return { error: loadErrorFromParse(path, parsed.error) }
  const value = parsed.value
  if (!isJsonObject(value) || !Array.isArray(value.artifacts)) {
    return { error: { code: 'invalid_artifact', message: `${path}: "artifacts" must be an array` } }
  }
  const seen = new Set<string>()
  const rows = value.artifacts.map((item, index): ManifestEntry => {
    const entry = parseRow(path, item, index)
    if (!('row' in entry)) return entry
    const key = JSON.stringify([entry.row.id, entry.row.kind, entry.row.version])
    if (seen.has(key)) {
      return invalidRow(
        path,
        index,
        `duplicate row for ${entry.row.kind} "${entry.row.id}" version "${entry.row.version}"`,
        'duplicate_row',
      )
    }
    seen.add(key)
    return entry
  })
  return { value, rows }
}
