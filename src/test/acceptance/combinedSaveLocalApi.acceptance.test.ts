// @vitest-environment node
// Acceptance tests for #14 (save a workflow and its layout in one change), server layer: the real local file API
// (createApiHandler over the file system, reached through createLoopbackFetch) and fsStore over a temp copy.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), copied to a temp directory per test.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findArtifact, prepareArtifactSave } from '@/domain/workspace'
import { loadEditorMeta, prepareEditorMetaSave, type WorkflowEditorMeta } from '@/domain/editorMeta'
import { applyPrepared, prepareChain } from '@/domain/change'
import { StudioError } from '@/domain/storage'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { copyFixtureWorkspace, listFiles, makeTempHome, readText, startApi, writeFiles } from './localApi'
import { WF } from './fixtureFiles'

const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'
const WF_REF: ArtifactRef = { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw', version: '' }

function layoutText(nodes: { id: string; x: number; y: number }[]): string {
  return JSON.stringify({ schema: 'workflow-studio/layout@1', nodes }, null, 2) + '\n'
}

let home: string
let cleanup: () => void

beforeEach(() => {
  ;({ home, cleanup } = makeTempHome())
})
afterEach(() => cleanup())

describe('AT-7: the local file API applies a multi-file change all or nothing', () => {
  it('AT-7: a conflict on the layout (second write) refuses the change and leaves workflow.json as it was', async () => {
    const { root } = copyFixtureWorkspace(home)
    const initialLayout = layoutText([
      { id: 'end', x: 400, y: 0 },
      { id: 'review_application', x: 200, y: 0 },
      { id: 'start', x: 0, y: 0 },
    ])
    writeFiles(root, { [LAYOUT]: initialLayout })
    const filesBefore = listFiles(root)
    const workflowBefore = readText(join(root, WF))

    const api = startApi(home)
    const opened = await api.client.open(root)
    const ws = opened.workspace
    const workflow = findArtifact(ws, WF_REF)!
    expect(workflow.loadError).toBeNull()
    const loaded = await loadEditorMeta(opened.store, workflow)
    expect(loaded.source?.text).toBe(initialLayout)

    // Another process changes the layout file after it was loaded.
    const outside = layoutText([
      { id: 'end', x: 999, y: 999 },
      { id: 'review_application', x: 200, y: 0 },
      { id: 'start', x: 0, y: 0 },
    ])
    writeFileSync(join(root, LAYOUT), outside)

    const value = (workflow.model as { value: Record<string, unknown> }).value
    const meta: WorkflowEditorMeta = {
      nodes: new Map([
        ['start', { x: 10, y: 20 }],
        ['review_application', { x: 200, y: 20 }],
        ['end', { x: 400, y: 20 }],
      ]),
    }
    const parts = await prepareChain(ws, [
      (w) => prepareArtifactSave(w, WF_REF, { ...value, name: 'Edited Flow' }),
      (w) => prepareEditorMetaSave(w, WF_REF, meta, loaded.source),
    ])
    expect(parts.map((p) => p.writes.map((w) => w.path))).toEqual([[WF], [LAYOUT]])

    let error: unknown
    try {
      await applyPrepared(opened.store, parts, 'Edit npqs_visual_sample_draw')
    } catch (e) {
      error = e
    }
    expect(error).toBeInstanceOf(StudioError)
    expect((error as StudioError).code).toBe('conflict')
    expect((error as StudioError).path).toBe(LAYOUT)

    expect(readText(join(root, WF))).toBe(workflowBefore)
    expect(readText(join(root, LAYOUT))).toBe(outside)
    // No temp or partial file is left anywhere in the workspace.
    expect(listFiles(root)).toEqual(filesBefore)
  })
})
