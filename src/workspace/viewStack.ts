import type { ArtifactRef } from '@/domain/artifacts/types'

export type StudioView = { screen: 'workspace' } | { screen: 'workflow'; ref: ArtifactRef }

/** The stack with `view` on top. */
export function openView(stack: StudioView[], view: StudioView): StudioView[] {
  return [...stack, view]
}

/** The stack down to and including the view at `depth`; at least its first view stays. */
export function backTo(stack: StudioView[], depth: number): StudioView[] {
  return stack.slice(0, Math.max(0, depth) + 1)
}
