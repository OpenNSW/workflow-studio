// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError, type WorkspaceStore } from '@/domain/storage'
import { openWorkspace } from '@/domain/workspace'
import { buildCatalogue, findEntry, pluginUsage, reloadPlugins } from '@/domain/plugins/catalogue'

const descriptor = (taskType: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({
    schema: 'workflow-studio/plugin@1.0',
    taskType,
    title: `${taskType} title`,
    source: 's',
    mode: 'sync',
    outputNamespace: 'optional',
    properties: { type: 'object', properties: {} },
    ...extra,
  })
const ok = (path: string, text: string) => ({ path, ok: true as const, text, etag: '"e"' })

describe('buildCatalogue', () => {
  const builtins = [{ path: 'builtin/A.json', text: descriptor('A') }]

  it('sorts entries by task type and records each origin', () => {
    const c = buildCatalogue([...builtins, { path: 'builtin/C.json', text: descriptor('C') }], {
      listed: [ok('plugins/B.json', descriptor('B'))],
    })
    expect(c.entries.map((e) => e.descriptor.taskType)).toEqual(['A', 'B', 'C'])
    expect(findEntry(c, 'B')?.origin).toEqual({ kind: 'workspace', path: 'plugins/B.json', overridesBuiltin: false })
    expect(findEntry(c, 'A')?.origin).toEqual({ kind: 'builtin', path: 'builtin/A.json' })
    expect(findEntry(c, 'Z')).toBeUndefined()
  })

  it('lets a workspace entry replace a built-in and says so', () => {
    const c = buildCatalogue(builtins, { listed: [ok('plugins/A.json', descriptor('A', { title: 'Mine' }))] })
    expect(c.entries).toHaveLength(1)
    expect(c.entries[0].descriptor.title).toBe('Mine')
    expect(c.entries[0].origin).toEqual({ kind: 'workspace', path: 'plugins/A.json', overridesBuiltin: true })
  })

  it('keeps the built-in when the workspace file fails, and lists the problem', () => {
    const c = buildCatalogue(builtins, { listed: [ok('plugins/A.json', '{ nope')] })
    expect(c.entries[0].origin.kind).toBe('builtin')
    expect(c.problems).toEqual([expect.objectContaining({ path: 'plugins/A.json', code: 'invalid_json' })])
  })

  it('reports a failed read with the store code and skips the file', () => {
    const c = buildCatalogue(builtins, {
      listed: [{ path: 'plugins/B.json', ok: false, code: 'too_large', message: 'big' }],
    })
    expect(c.problems).toEqual([{ path: 'plugins/B.json', code: 'too_large', message: 'big' }])
    expect(c.entries).toHaveLength(1)
  })

  it('reports a file whose name differs from its task type', () => {
    const c = buildCatalogue([], { listed: [ok('plugins/B.json', descriptor('C'))] })
    expect(c.problems[0].code).toBe('task_type_mismatch')
    expect(c.entries).toEqual([])
  })

  it('reports a broken built-in as a problem', () => {
    const c = buildCatalogue([{ path: 'builtin/A.json', text: '{' }], { listed: [] })
    expect(c.problems[0]).toMatchObject({ path: 'builtin/A.json', code: 'invalid_json' })
  })

  it('reports a listing failure and a bundle named plugins, keeping the built-ins', () => {
    const listError = { path: 'plugins', code: 'not_a_directory' as const, message: 'no' }
    expect(buildCatalogue(builtins, { listError })).toEqual({
      entries: expect.any(Array) as unknown[],
      problems: [listError],
    })
    const c = buildCatalogue(builtins, { dirIsBundle: true })
    expect(c.problems[0]).toMatchObject({ path: 'plugins', code: 'descriptor_dir_is_bundle' })
    expect(c.entries).toHaveLength(1)
  })

  it('keeps a file’s warnings on its entry', () => {
    const c = buildCatalogue([], { listed: [ok('plugins/B.json', descriptor('B', { extra: 1 }))] })
    expect(c.entries[0].warnings).toHaveLength(1)
  })
})

const MANIFEST = (rows: object[]) => JSON.stringify({ artifacts: rows })
const step = (id: string, taskType: unknown) => JSON.stringify({ id, task_type: taskType })

describe('pluginUsage', () => {
  it('groups loaded step templates by task type and lists the undescribed ones sorted', async () => {
    const ws = await openWorkspace(
      createMemoryStore({
        'b/manifest.json': MANIFEST([
          { id: 's1', kind: 'subtask_template', version: '', path: 's1.json' },
          { id: 's2', kind: 'subtask_template', version: '', path: 's2.json' },
          { id: 's3', kind: 'subtask_template', version: '', path: 's3.json' },
          { id: 's4', kind: 'subtask_template', version: '', path: 's4.json' },
          { id: 'w', kind: 'workflow', version: '', path: 'w.json' },
        ]),
        'b/s1.json': step('s1', 'USER_INPUT'),
        'b/s2.json': step('s2', 'ZED'),
        'b/s3.json': step('s3', 'ZED'),
        'b/s4.json': step('s4', null),
        'b/w.json': JSON.stringify({ id: 'w', nodes: [], edges: [] }),
      }),
    )
    const usage = pluginUsage(ws)
    expect(usage.steps.get('USER_INPUT')?.map((r) => r.id)).toEqual(['s1'])
    expect(usage.steps.get('ZED')?.map((r) => r.id)).toEqual(['s2', 's3'])
    expect(usage.steps.size).toBe(2)
    expect(usage.undescribed).toEqual([{ taskType: 'ZED', steps: usage.steps.get('ZED') }])
  })

  it('is empty for a workspace without steps', async () => {
    const usage = pluginUsage(await openWorkspace(createMemoryStore({})))
    expect(usage.steps.size).toBe(0)
    expect(usage.undescribed).toEqual([])
  })
})

describe('reloadPlugins', () => {
  it('reads the descriptors again and returns a workspace with a new catalogue', async () => {
    const store = createMemoryStore({ 'b/manifest.json': MANIFEST([]) })
    const ws = await openWorkspace(store)
    expect(findEntry(ws.plugins, 'MINE')).toBeUndefined()
    store.setFile('plugins/MINE.json', descriptor('MINE'))
    const next = await reloadPlugins(store, ws)
    expect(findEntry(next.plugins, 'MINE')).toBeDefined()
    expect(next.bundles).toBe(ws.bundles)
  })

  it('turns a StudioError from the listing into a problem and rethrows anything else', async () => {
    const store = createMemoryStore({})
    const ws = await openWorkspace(store)
    const failing = (error: Error): WorkspaceStore => ({
      ...store,
      listDescriptorFiles: () => Promise.reject(error),
    })
    const next = await reloadPlugins(failing(new StudioError('unreachable', 'down')), ws)
    expect(next.plugins.problems).toEqual([{ path: 'plugins', code: 'unreachable', message: 'down' }])
    expect(next.plugins.entries).toHaveLength(10)
    const domain = await reloadPlugins(failing(new StudioError('invalid_path', 'odd')), ws)
    expect(domain.plugins.problems).toEqual([{ path: 'plugins', code: 'io', message: 'odd' }])
    await expect(reloadPlugins(failing(new TypeError('boom')), ws)).rejects.toThrow('boom')
  })
})
