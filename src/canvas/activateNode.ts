import { nodeDrill, type OpenTarget } from '@/domain/drilldown'
import type { Artifact } from '@/domain/artifacts/types'
import type { ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import type { Chosen } from '@/canvas/graph/selection'
import type { ViewOrigin } from '@/workspace/viewStack'

/**
 * What Enter or a double-click on the selected node does: a TASK opens its task and a SPLIT_TASK its workflow, with the
 * node as the origin. Any other node, and any edge, does nothing.
 */
export function activateNode(
  ws: Workspace,
  index: ReferenceIndex,
  artifact: Artifact,
  chosen: Chosen,
  onOpen: (t: OpenTarget, from: ViewOrigin | null) => void,
): void {
  if (chosen.element !== 'node') return
  const drill = nodeDrill(ws, index, artifact, chosen.index)
  if ((drill.kind === 'task' || drill.kind === 'workflow') && drill.open !== null) {
    onOpen(drill.open, { workflow: artifact.ref, nodeId: chosen.id })
  }
}
