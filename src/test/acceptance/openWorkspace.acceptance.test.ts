// @vitest-environment node
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), copied to a temp directory per test.
// Runs against the real local file API (createApiHandler over the file system), reached through createLoopbackFetch.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolveRoot } from '@/server/rootPolicy'
import { copyFixtureWorkspace, listFiles, makeTempHome, startApi, STUDIO_ROOT } from './localApi'
import { MANIFEST } from './fixtureFiles'

let home: string
let cleanup: () => void

beforeEach(() => {
  ;({ home, cleanup } = makeTempHome())
})
afterEach(() => cleanup())

describe('AT-1: open a workspace and list its artifacts', () => {
  it('AT-1: one bundle npqs with 9 artifacts, each with id, kind and path; counts by kind; no load error', async () => {
    const { root, files } = copyFixtureWorkspace(home)
    const api = startApi(home)

    const opened = await api.client.open(root)

    expect(opened.root).toBe(root)
    expect(opened.workspace.bundles.map((b) => b.name)).toEqual(['npqs'])
    const bundle = opened.workspace.bundles[0]
    expect(bundle.manifestError).toBeNull()
    expect(bundle.artifacts).toHaveLength(9)

    const rows = (JSON.parse(files[MANIFEST]) as { artifacts: { id: string; kind: string; path: string }[] }).artifacts
    const listed = bundle.artifacts.map((a) => ({ id: a.ref.id, kind: a.ref.kind, path: a.path }))
    expect(listed).toEqual(
      expect.arrayContaining(rows.map((r) => ({ id: r.id, kind: r.kind, path: `npqs/${r.path}` }))),
    )

    const counts: Record<string, number> = {}
    for (const a of bundle.artifacts) counts[a.ref.kind] = (counts[a.ref.kind] ?? 0) + 1
    expect(counts).toEqual({ workflow: 2, task_template: 1, subtask_template: 2, generic_template: 4 })

    for (const a of bundle.artifacts) {
      expect(a.loadError, a.path).toBeNull()
      expect(a.model, a.path).not.toBeNull()
      // the API returned the file's exact bytes from disk
      expect(a.source?.text, a.path).toBe(files[a.path])
    }
  })
})

describe('AT-8: create a new workspace', () => {
  it('AT-8: demo/manifest.json is {"artifacts": []}; opening lists bundle demo with no artifacts', async () => {
    const dir = join(home, 'new-workspace')
    mkdirSync(dir)
    const api = startApi(home)

    const created = await api.client.create(dir, 'demo')

    expect(created.root).toBe(dir)
    expect(listFiles(dir)).toEqual(['demo/manifest.json'])
    const manifest = readFileSync(join(dir, 'demo/manifest.json'), 'utf8')
    expect(JSON.parse(manifest)).toEqual({ artifacts: [] })
    // formatJson({ artifacts: [] }, null, DEFAULT_FORMAT_OPTIONS), per the design's "Artifact files"
    expect(manifest).toBe('{ "artifacts": [] }\n')
    expect(created.workspace.bundles.map((b) => b.name)).toEqual(['demo'])
    expect(created.workspace.bundles[0].artifacts).toEqual([])

    const reopened = await startApi(home).client.open(dir)
    expect(reopened.root).toBe(dir)
    expect(reopened.workspace.bundles).toHaveLength(1)
    expect(reopened.workspace.bundles[0].name).toBe('demo')
    expect(reopened.workspace.bundles[0].manifestError).toBeNull()
    expect(reopened.workspace.bundles[0].artifacts).toEqual([])
  })
})

describe('AT-11: pointing at a bundle opens the workspace root', () => {
  it('AT-11: opening <workspace>/npqs in a git repo opens <workspace> with npqs preselected', async () => {
    const { root } = copyFixtureWorkspace(home)
    execFileSync('git', ['init', '-q', root])

    await expect(resolveRoot(join(root, 'npqs'), { homeDir: home, studioRoot: STUDIO_ROOT })).resolves.toEqual({
      root,
      selectedBundle: 'npqs',
    })

    const opened = await startApi(home).client.open(join(root, 'npqs'))
    expect(opened.root).toBe(root)
    expect(opened.selectedBundle).toBe('npqs')
    expect(opened.workspace.bundles.map((b) => b.name)).toEqual(['npqs'])
    expect(opened.workspace.bundles[0].artifacts).toHaveLength(9)
  })
})
