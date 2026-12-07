import type { Workspace } from '@/domain/workspace'

/** The bundles a new workflow can go in: those whose manifest loaded. */
export function creatableBundles(workspace: Workspace): string[] {
  return workspace.bundles.filter((b) => b.manifestError === null).map((b) => b.name)
}
