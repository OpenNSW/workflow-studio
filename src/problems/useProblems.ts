import { useDeferredValue, useMemo, useState } from 'react'
import type { ArtifactRef } from '@/domain/artifacts/types'
import type { ValidationContext } from '@/domain/validation/context'
import type { ArtifactEdit } from '@/domain/validation/overlay'
import { createProblemCache, viewProblems, type ProblemView } from '@/domain/validation/view'
import type { Workspace } from '@/domain/workspace'
import { canvasMarkers, type CanvasMarker } from '@/canvas/graph/markers'
import type { ElementKey } from '@/canvas/graph/selection'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'

export interface UseProblemsArgs {
  workspace: Workspace
  pins: ReadonlyMap<string, 'macro' | 'task'>
  edits: readonly ArtifactEdit[]
  /** The artifacts to list, or a function of the edited workspace's context for a scope that follows links. */
  scope: readonly ArtifactRef[] | ((ctx: ValidationContext) => readonly ArtifactRef[])
  /** The open workflow: its TASK nodes show what lies behind them. */
  workflow?: ArtifactRef
  graph?: WorkflowGraph
}

export type ProblemsState = ProblemView & {
  markers: ReadonlyMap<ElementKey, CanvasMarker>
  /** Why the check threw, or null. */
  failure: string | null
}

const EMPTY: ProblemView = { problems: [], counts: { errors: 0, warnings: 0 }, behind: new Map() }
const NO_MARKERS: ReadonlyMap<ElementKey, CanvasMarker> = new Map()

/**
 * The problems of what an editor shows, live: `edits` are laid over the workspace and the result follows them as they
 * change, deferred so typing stays responsive. Problems of artifacts the edits can't change are kept between passes.
 */
export function useProblems({ workspace, pins, edits, scope, workflow, graph }: UseProblemsArgs): ProblemsState {
  // Kept problems belong to one workspace and one set of pins; a save or a reload starts afresh.
  const [kept, setKept] = useState(() => ({ workspace, pins, cache: createProblemCache() }))
  let { cache } = kept
  if (kept.workspace !== workspace || kept.pins !== pins) {
    cache = createProblemCache()
    setKept({ workspace, pins, cache })
  }
  const deferred = useDeferredValue(edits)
  return useMemo(() => {
    try {
      const view = viewProblems(workspace, { pins, edits: deferred, scope, workflow, cache })
      const markers = graph === undefined ? NO_MARKERS : canvasMarkers(graph, view.problems, view.behind)
      return { ...view, markers, failure: null }
    } catch (e) {
      return { ...EMPTY, markers: NO_MARKERS, failure: e instanceof Error ? e.message : String(e) }
    }
  }, [workspace, pins, deferred, scope, workflow, graph, cache])
}
