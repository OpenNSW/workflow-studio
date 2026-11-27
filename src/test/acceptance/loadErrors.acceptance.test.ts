// @vitest-environment node
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there).
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, saveArtifact } from '@/domain/workspace'
import { fixtureFiles, MANIFEST } from './fixtureFiles'

const RENDER = 'npqs/npqs_visual_sample_draw/render.json'
const TASK_TEMPLATE = 'npqs/npqs_visual_sample_draw/task_template.json'

describe('AT-N2: a broken file does not break the workspace', () => {
  it('AT-N2: a truncated render.json shows a load error with file and line; others load; a save leaves it alone', async () => {
    const files = fixtureFiles()
    const lines = files[RENDER].split('\n')
    // cut after the 6th line: the document ends inside "files": [ ... ]
    const truncated = lines.slice(0, 6).join('\n')
    files[RENDER] = truncated
    const store = createMemoryStore(files)
    const ws = await openWorkspace(store)

    const artifacts = ws.bundles[0].artifacts
    expect(artifacts).toHaveLength(9)
    const broken = artifacts.filter((a) => a.loadError)
    expect(broken).toHaveLength(1)
    const render = broken[0]
    expect(render.path).toBe(RENDER)
    expect(render.model).toBeNull()
    expect(render.loadError!.code).toBe('invalid_json')
    expect(render.loadError!.message).toContain('render.json')
    expect(render.loadError!.line).toBeGreaterThanOrEqual(1)
    expect(render.loadError!.line).toBeLessThanOrEqual(7)
    expect(render.loadError!.message).toContain(String(render.loadError!.line))
    expect(artifacts.filter((a) => !a.loadError && a.model)).toHaveLength(8)

    const task = artifacts.find((a) => a.path === TASK_TEMPLATE)!
    const value = (task.model as { value: Record<string, unknown> }).value
    await saveArtifact(store, ws, task.ref, { ...value, claimable: false })
    expect(store.files()[RENDER]).toBe(truncated)
    expect(store.changes()).toHaveLength(1)
    expect(store.changes()[0].writes.map((w) => w.path)).toEqual([TASK_TEMPLATE])
  })
})

describe('AT-N5: a manifest row pointing to a missing file', () => {
  it('AT-N5: the row shows "file not found"; the other 9 load', async () => {
    const files = fixtureFiles()
    const manifest = JSON.parse(files[MANIFEST]) as { artifacts: Record<string, string>[] }
    manifest.artifacts.push({ id: 'npqs-missing', kind: 'workflow', version: '', path: 'npqs_missing/workflow.json' })
    files[MANIFEST] = JSON.stringify(manifest, null, 2) + '\n'
    const ws = await openWorkspace(createMemoryStore(files))

    const artifacts = ws.bundles[0].artifacts
    expect(artifacts).toHaveLength(10)
    const missing = artifacts.find((a) => a.ref.id === 'npqs-missing')!
    expect(missing.loadError).not.toBeNull()
    expect(missing.loadError!.code).toBe('not_found')
    expect(missing.loadError!.message).toContain('file not found')
    expect(missing.model).toBeNull()
    const others = artifacts.filter((a) => a !== missing)
    expect(others).toHaveLength(9)
    for (const a of others) {
      expect(a.loadError, a.path).toBeNull()
      expect(a.model, a.path).not.toBeNull()
    }
  })
})
