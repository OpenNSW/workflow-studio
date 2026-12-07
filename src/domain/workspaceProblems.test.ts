import { describe, expect, it } from 'vitest'
import type { Artifact } from '@/domain/artifacts/types'
import type { Workspace } from '@/domain/workspace'
import { workspaceProblems } from '@/domain/workspaceProblems'

function artifact(id: string, extra: Partial<Artifact> = {}): Artifact {
  return {
    ref: { bundle: 'b', kind: 'workflow', id, version: '' },
    path: `b/${id}.json`,
    rowPath: `${id}.json`,
    model: null,
    loadError: null,
    warnings: [],
    problems: [],
    source: null,
    ...extra,
  }
}

const bundle = (name: string, artifacts: Artifact[], manifestError = false) =>
  ({
    name,
    manifestPath: `${name}/manifest.json`,
    manifestError: manifestError ? { code: 'invalid_json', message: 'bad manifest' } : null,
    manifestSource: null,
    artifacts,
  }) as Workspace['bundles'][number]

const workspace = (bundles: Workspace['bundles']) => ({ bundles }) as Workspace

describe('workspaceProblems', () => {
  it('has nothing for a workspace where everything loads', () => {
    expect(workspaceProblems(workspace([bundle('b', [artifact('a')])]))).toEqual({ errors: 0, warnings: 0, items: [] })
    expect(workspaceProblems(workspace([]))).toEqual({ errors: 0, warnings: 0, items: [] })
  })

  it('lists load errors and manifest errors before warnings, each in workspace order', () => {
    const broken = artifact('broken', { loadError: { code: 'invalid_json', message: 'line 3' } })
    const odd = artifact('odd', { warnings: [{ code: 'id_mismatch', message: 'ids differ' }] })
    const alsoBroken = artifact('also', { loadError: { code: 'invalid_artifact', message: 'no id' } })
    const summary = workspaceProblems(workspace([bundle('b', [odd, broken]), bundle('c', [alsoBroken], true)]))
    expect(summary.errors).toBe(3)
    expect(summary.warnings).toBe(1)
    expect(summary.items.map((i) => [i.severity, i.bundle, i.path, i.text])).toEqual([
      ['error', 'b', 'b/broken.json', 'line 3'],
      ['error', 'c', 'c/manifest.json', 'bad manifest'],
      ['error', 'c', 'b/also.json', 'no id'],
      ['warning', 'b', 'b/odd.json', 'ids differ'],
    ])
    expect(summary.items[1].artifact).toBeNull()
    expect(summary.items[0].artifact).toBe(broken)
  })
})
