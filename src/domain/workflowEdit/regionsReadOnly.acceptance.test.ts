// Carried from 21a's debt review 2: a `regions` member that isn't a list makes region names read-only, and both refusals
// of a name (the edit and the save) carry their own code, `regions_read_only`, not `invalid_layout`. Their messages
// stay as they are. Fixture: test/fixtures/acceptance/workspace-tnsw-macros (see SOURCES.md there), npqs_workflow.json.
import { describe, expect, it } from 'vitest'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { loadEditorMeta } from '@/domain/editorMeta'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { layoutPathFor } from '@/shared/paths'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { centresOf } from '@/canvas/graph/placement'
import { fillPositions, type EditorState } from '@/domain/workflowEdit/state'
import { moveNode, renameRegion } from '@/domain/workflowEdit/ops'
import { workflowSaveSteps } from '@/domain/workflowEdit/saveSteps'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import { spyStore } from '@/test/acceptance/spyStore'

const WF_PATH = 'tnsw/npqs/npqs_workflow.json'
const LAYOUT = layoutPathFor(WF_PATH)!
const REF: ArtifactRef = { bundle: 'tnsw', kind: 'workflow', id: 'npqs-export-phytosanitary-reg', version: '' }
const LAB_SPLIT = 6
const ODD = `${JSON.stringify({ schema: 'workflow-studio/layout@1', nodes: [], regions: { lab_result_split: 'Lab' } }, null, 2)}\n`

async function setup() {
  const files = fixtureFiles('workspace-tnsw-macros')
  files[LAYOUT] = ODD
  const { store, calls } = spyStore(createMemoryStore(files))
  const ws = await openWorkspace(store)
  const artifact = findArtifact(ws, REF)!
  if (artifact.model?.kind !== 'workflow') throw new Error('not a loaded workflow')
  const loaded = await loadEditorMeta(store, artifact)
  expect(loaded.meta.regionsReadOnly).toBe(true)
  const definition = artifact.model.value
  const positions = fillPositions(
    loaded.meta.nodes,
    centresOf(layoutWorkflow(buildWorkflowGraph(definition), loaded.meta.nodes)),
  )
  const saved: EditorState = { definition, positions, regionsReadOnly: true }
  return { ws, calls, artifact, loaded, saved }
}

describe('Carried: read-only regions are refused with regions_read_only', () => {
  it('Carried: renameRegion refuses with regions_read_only and the same message', async () => {
    const { saved } = await setup()
    const outcome = renameRegion(saved, LAB_SPLIT, 'Lab results')
    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.refusal).toEqual({
      code: 'regions_read_only',
      field: 'region_name',
      message: 'Region names are read-only: the layout file’s regions isn’t a list',
    })
  })

  it('Carried: the layout save step throws regions_read_only, with the same message, when the state holds names', async () => {
    const { saved, loaded, artifact, calls } = await setup()
    const at = saved.positions.get('start')!
    const moved = moveNode(saved, 0, { x: at.x + 10, y: at.y })
    if (!moved.ok) throw new Error('move refused')
    const present: EditorState = { ...moved.state, regionNames: new Map([['lab_result_split', 'Lab results']]) }
    let thrown: unknown
    try {
      workflowSaveSteps({
        ref: REF,
        present,
        saved,
        meta: loaded.meta,
        layoutSource: loaded.source,
        layoutReadError: null,
        baseEtag: artifact.source!.etag,
      })
    } catch (e) {
      thrown = e
    }
    expect(thrown).toBeInstanceOf(StudioError)
    expect((thrown as StudioError).code).toBe('regions_read_only')
    expect((thrown as StudioError).message).toBe(
      'The layout file’s regions isn’t a list, so region names can’t be saved; the names would be lost',
    )
    expect(calls).toHaveLength(0)
  })
})
