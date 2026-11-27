// @vitest-environment node
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there).
import { describe, expect, it } from 'vitest'
import { createMemoryStore, type MemoryStore } from '@/domain/memoryStore'
import { openWorkspace, findArtifact, saveArtifact, createArtifact, type Workspace } from '@/domain/workspace'
import { StudioError } from '@/domain/storage'
import type { Artifact } from '@/domain/artifacts/types'
import { fixtureFiles, prettierJson, changedLines, WF, MANIFEST } from './fixtureFiles'

const TASK_TEMPLATE = 'npqs/npqs_visual_sample_draw/task_template.json'
const OFFICER_REVIEW = 'npqs/npqs_visual_sample_draw/officer_review.json'

async function open(files: Record<string, string> = fixtureFiles()): Promise<{ store: MemoryStore; ws: Workspace }> {
  const store = createMemoryStore(files)
  return { store, ws: await openWorkspace(store) }
}

function byPath(ws: Workspace, path: string): Artifact {
  const a = ws.bundles.flatMap((b) => b.artifacts).find((x) => x.path === path)
  expect(a, path).toBeDefined()
  return a!
}

function valueOf(a: Artifact): Record<string, unknown> {
  expect(a.loadError).toBeNull()
  const m = a.model
  if (!m || !('value' in m)) throw new Error(`no value model for ${a.path}`)
  return m.value as Record<string, unknown>
}

function changedPaths(before: Record<string, string>, after: Record<string, string>): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...keys].filter((k) => before[k] !== after[k]).sort()
}

describe('AT-4: a save without edits changes nothing on disk', () => {
  it('AT-4: saving every artifact unchanged writes no file', async () => {
    const original = fixtureFiles()
    const { store, ws } = await open(original)
    const artifacts = ws.bundles.flatMap((b) => b.artifacts)
    expect(artifacts).toHaveLength(9)
    for (const a of artifacts) {
      expect(a.loadError, a.path).toBeNull()
      const m = a.model!
      const next = 'value' in m ? m.value : (m as { text: string }).text
      await saveArtifact(store, ws, a.ref, next)
    }
    expect(store.changes()).toHaveLength(0)
    expect(store.files()).toEqual(original)
  })
})

describe('AT-5: one edit changes only that file and only that line', () => {
  it('AT-5: renaming the macro workflow changes one line of workflow.json', async () => {
    const original = fixtureFiles()
    // The fixture's checked-in form is Prettier-clean.
    expect(await prettierJson(original[WF])).toBe(original[WF])
    const { store, ws } = await open(original)
    const a = byPath(ws, WF)
    const value = valueOf(a)
    await saveArtifact(store, ws, a.ref, { ...value, name: 'Renamed Flow' })

    const after = store.files()
    expect(changedPaths(original, after)).toEqual([WF])
    expect(changedLines(original[WF], after[WF])).toBe(1)
    expect(after[WF]).toBe(original[WF].replace('"NPQS Draw Sample (Visual Inspection)"', '"Renamed Flow"'))

    const ws2 = await openWorkspace(store)
    const value2 = valueOf(byPath(ws2, WF))
    expect(value2.name).toBe('Renamed Flow')
    expect({ ...value2, name: value.name }).toEqual(value)
  })
})

describe('AT-7: create a new artifact and register it', () => {
  it('AT-7: new workflow file and one new manifest row, existing rows untouched', async () => {
    const original = fixtureFiles()
    const { store, ws } = await open(original)
    const value = {
      id: 'npqs-new-flow',
      nodes: [
        { id: 'start', type: 'START' },
        { id: 'end', type: 'END' },
      ],
      edges: [{ id: 'e1', source_id: 'start', target_id: 'end' }],
    }
    const ws2 = await createArtifact(store, ws, {
      bundle: 'npqs',
      id: 'npqs-new-flow',
      kind: 'workflow',
      path: 'npqs_new_flow/workflow.json',
      value,
    })

    const after = store.files()
    expect(JSON.parse(after['npqs/npqs_new_flow/workflow.json'])).toEqual(value)

    const oldTail = '    }\n  ]\n}\n'
    expect(original[MANIFEST].endsWith(oldTail)).toBe(true)
    const newTail = `    },
    {
      "id": "npqs-new-flow",
      "kind": "workflow",
      "version": "",
      "path": "npqs_new_flow/workflow.json"
    }
  ]
}
`
    expect(after[MANIFEST]).toBe(original[MANIFEST].slice(0, -oldTail.length) + newTail)
    expect(changedPaths(original, after)).toEqual([MANIFEST, 'npqs/npqs_new_flow/workflow.json'])

    const created = findArtifact(ws2, { bundle: 'npqs', kind: 'workflow', id: 'npqs-new-flow' })
    expect(created?.path).toBe('npqs/npqs_new_flow/workflow.json')
    const reopened = await openWorkspace(store)
    expect(reopened.bundles[0].artifacts).toHaveLength(10)
  })
})

describe('AT-13: saves match Prettier exactly', () => {
  it('AT-13: a 4-space, fully expanded task_template is rewritten as Prettier writes it', async () => {
    const files = fixtureFiles()
    const source = JSON.stringify(JSON.parse(files[TASK_TEMPLATE]), null, 4) + '\n'
    files[TASK_TEMPLATE] = source
    const { store, ws } = await open(files)
    const a = byPath(ws, TASK_TEMPLATE)
    const value = valueOf(a)
    expect(value.claimable).toBe(true)
    await saveArtifact(store, ws, a.ref, { ...value, claimable: false })

    expect(source).toContain('"claimable": true')
    const expected = await prettierJson(source.replace('"claimable": true', '"claimable": false'))
    const written = store.files()[TASK_TEMPLATE]
    expect(written).toBe(expected)
    expect(written).toContain('"roles": ["officer"]')
    expect(changedPaths(files, store.files())).toEqual([TASK_TEMPLATE])
  })
})

describe('AT-14: a Prettier-clean file keeps its inline objects', () => {
  it('AT-14: one scalar change is one changed line and inline objects stay inline', async () => {
    const files = fixtureFiles()
    const clean = await prettierJson(files[OFFICER_REVIEW])
    const inline = clean.split('\n').filter((l) => /\{ .* \}/.test(l))
    expect(inline.length).toBeGreaterThanOrEqual(1)
    files[OFFICER_REVIEW] = clean

    const { store, ws } = await open(files)
    const a = byPath(ws, OFFICER_REVIEW)
    const value = valueOf(a)
    await saveArtifact(store, ws, a.ref, { ...value, output_namespace: 'reviewform2' })

    const written = store.files()[OFFICER_REVIEW]
    expect(changedLines(clean, written)).toBe(1)
    expect(written).toBe(clean.replace('"output_namespace": "reviewform"', '"output_namespace": "reviewform2"'))
    const lines = written.split('\n')
    for (const l of inline) expect(lines).toContain(l)
  })
})

describe('AT-N3: no duplicate manifest rows', () => {
  it('AT-N3: creating a workflow with an existing id is refused and names the existing path', async () => {
    const original = fixtureFiles()
    const { store, ws } = await open(original)
    const attempt = createArtifact(store, ws, {
      bundle: 'npqs',
      id: 'npqs_visual_sample_draw',
      kind: 'workflow',
      path: 'npqs_dup/workflow.json',
      value: { id: 'npqs_visual_sample_draw', nodes: [], edges: [] },
    })
    await expect(attempt).rejects.toBeInstanceOf(StudioError)
    await expect(attempt).rejects.toMatchObject({ code: 'duplicate_artifact' })
    await expect(attempt).rejects.toThrow(WF)
    expect(store.changes()).toHaveLength(0)
    expect(store.files()).toEqual(original)
  })
})

describe('AT-N4: no silent overwrite of an outside change', () => {
  it('AT-N4: a save after an outside edit is a conflict and the outside text stays', async () => {
    const original = fixtureFiles()
    const { store, ws } = await open(original)
    const a = byPath(ws, WF)
    const value = valueOf(a)
    const outside = original[WF].replace('"NPQS Draw Sample (Visual Inspection)"', '"Changed elsewhere"')
    store.setFile(WF, outside)

    const attempt = saveArtifact(store, ws, a.ref, { ...value, name: 'Studio edit' })
    await expect(attempt).rejects.toBeInstanceOf(StudioError)
    await expect(attempt).rejects.toMatchObject({ code: 'conflict' })
    expect(store.files()[WF]).toBe(outside)
    expect(store.changes()).toHaveLength(0)
  })
})
