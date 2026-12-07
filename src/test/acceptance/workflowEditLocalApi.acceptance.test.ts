// @vitest-environment node
// Acceptance tests for #5 (edit workflows), server layer: an edit saved the way the editor saves it (the pure save
// steps, the gate, #14's prepare and apply) through the real local file API over a temp copy.
// Fixture: test/fixtures/acceptance/workspace-npqs-apply (see SOURCES.md there), copied to a temp directory per test.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { applyPrepared, prepareChain } from '@/domain/change'
import { loadEditorMeta } from '@/domain/editorMeta'
import { findArtifact } from '@/domain/workspace'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { centresOf } from '@/canvas/graph/placement'
import { fillPositions, type EditorState } from '@/domain/workflowEdit/state'
import { setEdgeCondition } from '@/domain/workflowEdit/ops'
import { workflowSaveSteps } from '@/domain/workflowEdit/saveSteps'
import { gateSave } from '@/domain/saveCheck'
import { changedLines, fixtureFiles } from './fixtureFiles'
import { listFiles, makeTempHome, readText, startApi, writeFiles } from './localApi'

const APPLY_WF = 'tnsw/npqs/1-apply/workflow.json'
const REF: ArtifactRef = { bundle: 'tnsw', kind: 'workflow', id: 'npqs-apply-phyto-cert', version: '' }

let home: string
let cleanup: () => void

beforeEach(() => {
  ;({ home, cleanup } = makeTempHome())
})
afterEach(() => cleanup())

describe('AT-9: one condition edit changes one line', () => {
  it('AT-9: e_approve’s condition saved through the local API: one changed line in workflow.json, no layout file', async () => {
    const root = join(home, 'ws')
    mkdirSync(root)
    const files = fixtureFiles('workspace-npqs-apply')
    writeFiles(root, files)
    const listedBefore = listFiles(root)

    const api = startApi(home)
    const opened = await api.client.open(root)
    const artifact = findArtifact(opened.workspace, REF)!
    if (artifact.model?.kind !== 'workflow') throw new Error('npqs-apply-phyto-cert is not a loaded workflow')
    const loaded = await loadEditorMeta(opened.store, artifact)
    const definition = artifact.model.value
    const positions = fillPositions(
      loaded.meta.nodes,
      centresOf(layoutWorkflow(buildWorkflowGraph(definition), loaded.meta.nodes)),
    )
    const saved: EditorState = { definition, positions }

    const index = definition.edges.findIndex((e) => e.id === 'e_approve')
    const outcome = setEdgeCondition(saved, index, "reviewerform.review_outcome in ['approve']")
    if (!outcome.ok) throw new Error(`refused: ${outcome.refusal.code}`)

    const parts = await prepareChain(
      opened.workspace,
      workflowSaveSteps({
        ref: REF,
        present: outcome.state,
        saved,
        meta: loaded.meta,
        layoutSource: loaded.source,
        layoutReadError: null,
        baseEtag: artifact.source!.etag,
      }),
    )
    gateSave(parts, { pins: new Map() })
    const applied = await applyPrepared(opened.store, parts, 'Edit workflow npqs-apply-phyto-cert')
    expect(applied.written).toBe(true)

    expect(listFiles(root)).toEqual(listedBefore)
    for (const path of Object.keys(files)) {
      if (path !== APPLY_WF) expect(readText(join(root, path)), path).toBe(files[path])
    }
    const after = readText(join(root, APPLY_WF))
    expect(changedLines(files[APPLY_WF], after)).toBe(1)
    expect(after).toBe(
      files[APPLY_WF].replace(
        `"condition": "reviewerform.review_outcome == 'approve'"`,
        `"condition": "reviewerform.review_outcome in ['approve']"`,
      ),
    )
  })
})
