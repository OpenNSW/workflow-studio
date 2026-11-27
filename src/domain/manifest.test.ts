// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { parseManifest } from '@/domain/manifest'

function manifest(rows: unknown[]): string {
  return JSON.stringify({ artifacts: rows })
}

describe('parseManifest', () => {
  it('parses rows, defaulting a missing version to the empty string', () => {
    const r = parseManifest(
      manifest([
        { id: 'a', kind: 'workflow', path: 'a/w.json' },
        { id: 'b', kind: 'static_data', version: '2', path: 'b.json' },
      ]),
    )
    if ('error' in r) throw new Error(r.error.message)
    expect(r.rows).toEqual([
      { row: { id: 'a', kind: 'workflow', version: '', path: 'a/w.json' } },
      { row: { id: 'b', kind: 'static_data', version: '2', path: 'b.json' } },
    ])
  })

  it('keeps members the studio does not read in the value', () => {
    const r = parseManifest('{"artifacts": [], "x_future": 1}')
    expect(r).toMatchObject({ value: { x_future: 1 } })
  })

  it('reports a row with a missing or empty id, kind or path', () => {
    for (const field of ['id', 'kind', 'path']) {
      const row: Record<string, unknown> = { id: 'a', kind: 'workflow', path: 'w.json' }
      delete row[field]
      const missing = parseManifest(manifest([row]))
      expect(missing).toMatchObject({ rows: [{ index: 0, error: { code: 'invalid_row' } }] })
      row[field] = ''
      expect(parseManifest(manifest([row]))).toMatchObject({ rows: [{ index: 0, error: { code: 'invalid_row' } }] })
    }
  })

  it('reports a row that is not an object and a version that is not a string', () => {
    expect(parseManifest(manifest([5]))).toMatchObject({ rows: [{ error: { code: 'invalid_row' } }] })
    expect(parseManifest(manifest([{ id: 'a', kind: 'k', path: 'p.json', version: 2 }]))).toMatchObject({
      rows: [{ error: { code: 'invalid_row' } }],
    })
  })

  it('reports a repeated (id, kind, version) on the later row only', () => {
    const r = parseManifest(
      manifest([
        { id: 'a', kind: 'workflow', path: 'x.json' },
        { id: 'a', kind: 'workflow', version: '', path: 'y.json' },
        { id: 'a', kind: 'workflow', version: '2', path: 'z.json' },
        { id: 'a', kind: 'task_template', path: 'w.json' },
      ]),
    )
    if ('error' in r) throw new Error(r.error.message)
    expect(r.rows.map((e) => ('row' in e ? 'row' : e.error.code))).toEqual(['row', 'duplicate_row', 'row', 'row'])
  })

  it('names the file and the row index in row errors', () => {
    const r = parseManifest(manifest([{ id: 'a' }]), 'npqs/manifest.json')
    if ('error' in r) throw new Error('rows expected')
    const entry = r.rows[0]
    expect('error' in entry && entry.error.message).toContain('npqs/manifest.json: artifacts[0]')
  })

  it('reports invalid JSON with a position', () => {
    expect(parseManifest('{"artifacts": [')).toMatchObject({ error: { code: 'invalid_json', line: 1 } })
  })

  it('reports a manifest without an artifacts array', () => {
    expect(parseManifest('{}')).toMatchObject({ error: { code: 'invalid_artifact' } })
    expect(parseManifest('{"artifacts": {}}')).toMatchObject({ error: { code: 'invalid_artifact' } })
    expect(parseManifest('[]')).toMatchObject({ error: { code: 'invalid_artifact' } })
  })
})
