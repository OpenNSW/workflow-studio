// @vitest-environment node
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there).
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, findArtifact } from '@/domain/workspace'
import { loadEditorMeta, saveEditorMeta, type WorkflowEditorMeta } from '@/domain/editorMeta'
import { fixtureFiles, WF, MANIFEST } from './fixtureFiles'

const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'

async function setup() {
  const original = fixtureFiles()
  const store = createMemoryStore(original)
  const ws = await openWorkspace(store)
  const workflow = findArtifact(ws, { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw' })!
  expect(workflow.loadError).toBeNull()
  return { original, store, ws, workflow }
}

describe('AT-9: editor metadata stays out of artifacts', () => {
  it('AT-9: positions round trip through .layout and touch no artifact file', async () => {
    const { original, store, workflow } = await setup()
    const loaded = await loadEditorMeta(store, workflow)
    expect(loaded.source).toBeNull()
    const meta: WorkflowEditorMeta = {
      nodes: new Map([
        ['start', { x: 10, y: 20 }],
        ['review_application', { x: 200, y: 20 }],
        ['end', { x: 400, y: 20 }],
      ]),
    }
    await saveEditorMeta(store, workflow, meta, loaded.source)

    const reopened = await openWorkspace(store)
    const workflow2 = findArtifact(reopened, { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw' })!
    const back = await loadEditorMeta(store, workflow2)
    expect([...back.meta.nodes.entries()].sort()).toEqual([...meta.nodes.entries()].sort())

    const after = store.files()
    expect(after[LAYOUT]).toBeDefined()
    expect(after[WF]).toBe(original[WF])
    expect(after[MANIFEST]).toBe(original[MANIFEST])
    expect(after[MANIFEST]).not.toContain('layout')
    expect(Object.keys(after).sort()).toEqual([...Object.keys(original), LAYOUT].sort())
    expect(Object.keys(after).filter((k) => k.endsWith('.json') && !(k in original))).toEqual([])
  })
})

describe('AT-12: layout files are deterministic', () => {
  it('AT-12: sorted by id, whole numbers, 2-space JSON with a trailing newline, second save writes nothing', async () => {
    const { store, workflow } = await setup()
    const first: WorkflowEditorMeta = {
      nodes: new Map([
        ['end', { x: 120.6, y: 40.4 }],
        ['start', { x: 0.5, y: 99.5 }],
        ['review_application', { x: 300.49, y: -0.2 }],
      ]),
    }
    const saved = await saveEditorMeta(store, workflow, first, null)
    expect(saved.written).toBe(true)

    const expected =
      JSON.stringify(
        {
          schema: 'workflow-studio/layout@1',
          nodes: [
            { id: 'end', x: 121, y: 40 },
            { id: 'review_application', x: 300, y: 0 },
            { id: 'start', x: 1, y: 100 },
          ],
        },
        null,
        2,
      ) + '\n'
    const text = store.files()[LAYOUT]
    expect(text).toBe(expected)
    expect(text.endsWith('}\n')).toBe(true)
    expect(text).not.toContain('-0')

    const changesBefore = store.changes().length
    const second: WorkflowEditorMeta = {
      nodes: new Map([
        ['review_application', { x: 300.49, y: -0.2 }],
        ['start', { x: 0.5, y: 99.5 }],
        ['end', { x: 120.6, y: 40.4 }],
      ]),
    }
    const again = await saveEditorMeta(store, workflow, second, saved.source)
    expect(again.written).toBe(false)
    expect(store.changes()).toHaveLength(changesBefore)
    expect(store.files()[LAYOUT]).toBe(text)
  })
})
