// @vitest-environment node
// Fixtures: test/fixtures/acceptance/workspace-trade-split and workspace-npqs (see SOURCES.md there), copied to a temp
// directory per test. Runs against the real local file API (createApiHandler over the file system), reached through
// createLoopbackFetch.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiErrorBody } from '@/shared/wire'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import { initWorkspace } from '@/domain/workspace'
import { buildReferenceIndex } from '@/domain/references'
import { findEntry, pluginUsage } from '@/domain/plugins/catalogue'
import { checkPluginProperties, describeStep } from '@/domain/plugins/step'
import { fixtureFiles } from './fixtureFiles'
import { etagOfText, listFiles, makeTempHome, post, readText, startApi, writeFiles } from './localApi'
import { allSteps, builtinDescriptor, descriptorText, minimalDescriptor, stepOf } from './pluginFixtures'

let home: string
let cleanup: () => void

beforeEach(() => {
  ;({ home, cleanup } = makeTempHome())
})
afterEach(() => cleanup())

function snapshot(dir: string): Record<string, string> {
  return Object.fromEntries(listFiles(dir).map((p) => [p, readText(join(dir, p))]))
}

function errorCode(json: unknown): string | undefined {
  return (json as ApiErrorBody | null)?.error?.code
}

/** Writes a fixture workspace plus `extra` files to `<home>/ws`. */
function workspaceFrom(fixture: string, extra: Record<string, string>): string {
  const root = join(home, 'ws')
  mkdirSync(root)
  writeFiles(root, { ...fixtureFiles(fixture), ...extra })
  return root
}

const HSCODE_DESCRIPTOR = descriptorText(
  minimalDescriptor('HSCODE_SPLIT_BUILDER', {
    type: 'object',
    required: ['mappings'],
    properties: {
      mappings: {
        type: 'object',
        additionalProperties: { type: 'array', items: { type: 'string', 'x-ref': { kind: 'workflow' } } },
      },
    },
  }),
)

describe('AT-7: a workspace descriptor works like a built-in', () => {
  it('AT-7: plugins/HSCODE_SPLIT_BUILDER.json is loaded through the local API; the step has a field, no problems and 8 dangling references', async () => {
    const root = workspaceFrom('workspace-trade-split', { 'plugins/HSCODE_SPLIT_BUILDER.json': HSCODE_DESCRIPTOR })
    const api = startApi(home)

    // The local API answers file routes only for a root that open or create accepted.
    const { workspace: ws } = await api.client.open(root)

    const listing = await post(api.fetch, '/api/fs/descriptors', { root })
    expect(listing.status).toBe(200)
    expect(listing.json).toEqual({ files: ['plugins/HSCODE_SPLIT_BUILDER.json'] })

    expect(ws.plugins.problems).toEqual([])
    const entry = findEntry(ws.plugins, 'HSCODE_SPLIT_BUILDER')
    expect(entry).toBeDefined()
    expect(entry!.origin).toEqual({
      kind: 'workspace',
      path: 'plugins/HSCODE_SPLIT_BUILDER.json',
      overridesBuiltin: false,
    })
    expect(entry!.warnings).toEqual([])

    const { artifact, step } = stepOf(ws, 'tnsw', 'trade-prepare-split-items--transform')
    const d = describeStep(step, ws.plugins)
    expect(d.opaque).toBe(false)
    expect(d.entry?.descriptor.taskType).toBe('HSCODE_SPLIT_BUILDER')
    const mappings = d.fields.find((f) => f.name === 'mappings')
    expect(mappings).toMatchObject({ pointer: '/plugin_properties/mappings', required: true, present: true })
    // `replaces` is not declared by this descriptor.
    expect(d.undeclared.map((u) => u.name)).toEqual(['replaces'])
    expect(checkPluginProperties(step, ws.plugins)).toEqual([])

    // One reference per distinct workflow id in the mappings lists, each with every pointer that holds it.
    const lists = (step.plugin_properties as { mappings: Record<string, string[]> }).mappings
    const expected = new Map<string, string[]>()
    for (const [code, ids] of Object.entries(lists)) {
      ids.forEach((id, i) => {
        if (!expected.has(id)) expected.set(id, [])
        expected.get(id)!.push(`/plugin_properties/mappings/${code}/${i}`)
      })
    }
    expect(expected.size).toBe(8)
    expect([...expected.keys()]).toContain('sltb-blendsheet-approval')

    const index = buildReferenceIndex(ws)
    const refs = index.outgoing(artifact.ref)
    expect(refs).toHaveLength(8)
    expect(refs.map((r) => r.targetId).sort()).toEqual([...expected.keys()].sort())
    for (const r of refs) {
      expect(r.target, r.targetId).toBeNull()
      expect(r.targetKinds, r.targetId).toEqual(['workflow'])
      expect(r.targetBundle, r.targetId).toBe('tnsw')
      expect(r.pointers, r.targetId).toEqual(expected.get(r.targetId))
      expect(r.pointer, r.targetId).toBe(expected.get(r.targetId)![0])
    }
    const danglingFromStep = index.dangling.filter((r) => r.from.id === 'trade-prepare-split-items--transform')
    expect(danglingFromStep.map((r) => r.targetId).sort()).toEqual([...expected.keys()].sort())

    expect(pluginUsage(ws).undescribed).toEqual([])
    expect(pluginUsage(ws).steps.get('HSCODE_SPLIT_BUILDER')).toEqual([artifact.ref])
  })
})

describe('AT-N3: descriptors are read-only and stay out of bundles', () => {
  it('AT-N3: loading and describing changes no file; writes under plugins/ are refused; npqs/plugins/X.json is not a descriptor', async () => {
    const myCall = descriptorText({ ...builtinDescriptor('AUTH_API_CALL'), taskType: 'MY_API_CALL', title: 'My call' })
    const root = workspaceFrom('workspace-npqs', {
      'plugins/MY_API_CALL.json': myCall,
      'npqs/plugins/X.json': descriptorText(minimalDescriptor('X', { type: 'object', properties: {} })),
    })
    const before = snapshot(root)
    const api = startApi(home)

    const { workspace: ws, store } = await api.client.open(root)
    expect(ws.plugins.problems).toEqual([])
    expect(findEntry(ws.plugins, 'MY_API_CALL')?.origin.kind).toBe('workspace')
    const steps = allSteps(ws)
    expect(steps).toHaveLength(2)
    for (const { step } of steps) {
      describeStep(step, ws.plugins)
      checkPluginProperties(step, ws.plugins)
    }
    buildReferenceIndex(ws)
    pluginUsage(ws)
    expect(snapshot(root)).toEqual(before)

    // The descriptor inside a bundle is neither listed nor loaded.
    expect(findEntry(ws.plugins, 'X')).toBeUndefined()
    expect(ws.plugins.entries.some((e) => e.origin.path.includes('npqs/plugins'))).toBe(false)
    expect(ws.plugins.problems.some((p) => p.path.includes('npqs/plugins'))).toBe(false)
    const listing = await post(api.fetch, '/api/fs/descriptors', { root })
    expect(listing.json).toEqual({ files: ['plugins/MY_API_CALL.json'] })

    // A write to the descriptor's path through the local API is refused.
    const write = await post(api.fetch, '/api/fs/change', {
      root,
      change: {
        writes: [{ path: 'plugins/MY_API_CALL.json', text: '{}\n', ifMatch: etagOfText(myCall) }],
        summary: 'Edit descriptor',
      },
    })
    expect(write.status).toBe(403)
    expect(errorCode(write.json)).toBe('path_not_allowed')

    // So is creating any file under plugins/, plugins/manifest.json included.
    for (const path of ['plugins/NEW_TYPE.json', 'plugins/manifest.json']) {
      const create = await post(api.fetch, '/api/fs/change', {
        root,
        change: { writes: [{ path, text: '{}\n', ifMatch: null }], summary: `Create ${path}` },
      })
      expect(create.status, path).toBe(403)
      expect(errorCode(create.json), path).toBe('path_not_allowed')
    }

    // The store the client handed back refuses it too.
    await expect(
      store.applyChange({
        writes: [{ path: 'plugins/MY_API_CALL.json', text: '{}\n', ifMatch: etagOfText(myCall) }],
        summary: 'Edit descriptor',
      }),
    ).rejects.toMatchObject({ code: 'path_not_allowed' })

    expect(snapshot(root)).toEqual(before)
  })

  it('AT-N3 (Decisions): the shared write rule refuses plugins/** in the memory store, and no bundle may be named plugins', async () => {
    const store = createMemoryStore({ ...fixtureFiles('workspace-npqs'), 'plugins/MY_API_CALL.json': '{}\n' })
    for (const path of ['plugins/MY_API_CALL.json', 'plugins/manifest.json']) {
      const err = await store.applyChange({ writes: [{ path, text: '{}\n', ifMatch: null }], summary: 'x' }).then(
        () => null,
        (e: unknown) => e,
      )
      expect(err, path).toBeInstanceOf(StudioError)
      expect((err as StudioError).code, path).toBe('path_not_allowed')
    }
    expect(store.changes()).toHaveLength(0)

    await expect(initWorkspace(createMemoryStore({}), 'plugins')).rejects.toMatchObject({
      code: 'invalid_bundle_name',
    })
  })
})
