import type { Artifact, ArtifactKind } from '@/domain/artifacts/types'
import type { PluginCatalogue } from '@/domain/plugins/catalogue'
import { buildReferenceIndex, type ReferenceIndex } from '@/domain/references'
import { findArtifact, type Workspace } from '@/domain/workspace'

export interface ValidationOptions {
  /** The pinned level by workflow path. */
  pins?: ReadonlyMap<string, 'macro' | 'task'>
}

/** What the rules read: the workspace, the index of its links (with the level rule) and the plugin catalogue. */
export interface ValidationContext {
  readonly workspace: Workspace
  readonly index: ReferenceIndex
  readonly catalogue: PluginCatalogue
}

export function createValidationContext(ws: Workspace, options: ValidationOptions = {}): ValidationContext {
  return {
    workspace: ws,
    index: buildReferenceIndex(ws, new Map(options.pins ?? [])),
    catalogue: ws.plugins,
  }
}

/** The artifact `bundle/kind/id` the index resolves, or else one that is listed but didn't load. */
export function lookup(ctx: ValidationContext, bundle: string, kind: ArtifactKind, id: string): Artifact | undefined {
  if (id === '') return undefined
  return ctx.index.resolve(bundle, id, kind) ?? findArtifact(ctx.workspace, { bundle, kind, id })
}
