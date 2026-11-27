import type { ArtifactRef } from '@/domain/artifacts/types'
import type { PrepareStep } from '@/domain/change'
import {
  prepareEditorMetaSave,
  type LoadedEditorMeta,
  type RegionMeta,
  type WorkflowEditorMeta,
} from '@/domain/editorMeta'
import { StudioError } from '@/domain/storage'
import { findArtifact, prepareArtifactSave } from '@/domain/workspace'
import { layoutPartNeeded, type EditorState, type SavedBaseline } from '@/domain/workflowEdit/state'

export interface WorkflowSaveInput {
  ref: ArtifactRef
  present: EditorState
  saved: SavedBaseline
  meta: WorkflowEditorMeta
  layoutSource: LoadedEditorMeta['source']
  /** Set when the layout file couldn't be read when the editor opened. */
  layoutReadError: string | null
  /** Etag of the workflow source that `saved` matches. */
  baseEtag: string
  overwriteInvalidLayout?: boolean
}

/** What a refused save says when the file on disk is not the one the editor started from. */
export function CONFLICT_MESSAGE(path: string): string {
  return (
    `${path} changed since this editor opened it. Nothing was saved; your edits are still here. ` +
    'To go on, copy your edits if you want them, then discard them and reload the file from disk.'
  )
}

/**
 * The region entries to write: a name for each key of `names`, with the unknown members of the entry `meta` already holds
 * for that split. A name that isn't in `names` isn't written, and `meta`'s names never come back.
 */
function regionsToWrite(meta: WorkflowEditorMeta, names: ReadonlyMap<string, string> | undefined) {
  const regions = new Map<string, RegionMeta>()
  for (const [split, name] of names ?? []) {
    const extra = meta.regions?.get(split)?.extra
    regions.set(split, extra === undefined ? { name } : { name, extra })
  }
  return regions
}

/**
 * The steps that save an edit: the workflow, then its layout when a node moved, a region was named or the structure changed. The workflow
 * step refuses with `conflict`, before any store call, when the workspace's source etag differs from `baseEtag`.
 * Throws `layout_unreadable` when the layout step is needed but the layout file couldn't be read.
 */
export function workflowSaveSteps(input: WorkflowSaveInput): PrepareStep[] {
  const { ref, present, saved, meta, layoutSource, layoutReadError, baseEtag } = input
  const steps: PrepareStep[] = [
    (ws) => {
      const artifact = findArtifact(ws, ref)
      if (artifact?.source != null && artifact.source.etag !== baseEtag) {
        throw new StudioError('conflict', CONFLICT_MESSAGE(artifact.path), artifact.path)
      }
      return prepareArtifactSave(ws, ref, present.definition)
    },
  ]
  if (layoutPartNeeded(present, saved)) {
    if (layoutReadError !== null) {
      throw new StudioError(
        'layout_unreadable',
        `The layout file couldn't be read (${layoutReadError}); reopen the workflow to save moves`,
      )
    }
    const next: WorkflowEditorMeta = { ...meta, nodes: new Map(present.positions) }
    if (!meta.regionsReadOnly) next.regions = regionsToWrite(meta, present.regionNames)
    steps.push((ws) =>
      prepareEditorMetaSave(ws, ref, next, layoutSource, { overwriteInvalid: input.overwriteInvalidLayout }),
    )
  }
  return steps
}
