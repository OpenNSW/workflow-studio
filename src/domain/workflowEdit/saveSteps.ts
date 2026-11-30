import type { ArtifactRef } from '@/domain/artifacts/types'
import type { PrepareStep } from '@/domain/change'
import {
  prepareEditorMetaSave,
  type LoadedEditorMeta,
  type RegionMeta,
  type WorkflowEditorMeta,
} from '@/domain/editorMeta'
import { isJsonObject } from '@/domain/artifacts/parse'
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
 * The region entries to write, from the editor state: an entry for each split that has a name or other members. The
 * other members come from `present.regionExtras`; a state that doesn't carry them takes the ones `meta` holds for a split
 * that is still named. A name or member that isn't in the state isn't written, so a reset name stays gone.
 */
function regionsToWrite(meta: WorkflowEditorMeta, present: EditorState): Map<string, RegionMeta> {
  const regions = new Map<string, RegionMeta>()
  const extras = present.regionExtras
  const splits = new Set([...(present.regionNames?.keys() ?? []), ...(extras?.keys() ?? [])])
  for (const split of [...splits].sort()) {
    const name = present.regionNames?.get(split)
    const extra = extras === undefined ? meta.regions?.get(split)?.extra : extras.get(split)
    const region: RegionMeta = {}
    if (name !== undefined) region.name = name
    if (extra !== undefined && Object.keys(extra).length > 0) region.extra = extra
    if (name !== undefined || region.extra !== undefined) regions.set(split, region)
  }
  return regions
}

/**
 * The steps that save an edit: the workflow, then its layout when a node moved, a region was named or the structure changed.
 * With a read-only `regions` the layout step throws `invalid_layout` if the state holds names, rather than drop them. The workflow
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
    if (meta.regionsReadOnly) {
      if ((present.regionNames?.size ?? 0) > 0) {
        throw new StudioError(
          'invalid_layout',
          'The layout file’s regions isn’t a list, so region names can’t be saved; the names would be lost',
        )
      }
    } else {
      next.regions = regionsToWrite(meta, present)
      // An entry the file holds twice for one split is written once.
      const written = new Set(next.regions.keys())
      const rest = (meta.unmodelledRegions ?? []).filter(
        (entry) => !(isJsonObject(entry) && typeof entry.split === 'string' && written.has(entry.split)),
      )
      if (rest.length > 0 || meta.unmodelledRegions !== undefined) next.unmodelledRegions = rest
    }
    steps.push((ws) =>
      prepareEditorMetaSave(ws, ref, next, layoutSource, { overwriteInvalid: input.overwriteInvalidLayout }),
    )
  }
  return steps
}
