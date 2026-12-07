import { nodeDrill, stepJump, type OpenTarget } from '@/domain/drilldown'
import type { Artifact } from '@/domain/artifacts/types'
import type { ReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import type { Chosen } from '@/canvas/graph/selection'
import type { ViewOrigin } from '@/workspace/viewStack'

/**
 * What Enter or a double-click on the selected node does: a TASK opens its task, or the workflow its step template links
 * to; a SPLIT_TASK opens its workflow. The node is the origin of what opens. Returns null when something opened, and
 * otherwise why nothing did.
 */
export function activateNode(
  ws: Workspace,
  index: ReferenceIndex,
  artifact: Artifact,
  chosen: Chosen,
  onOpen: (t: OpenTarget, from: ViewOrigin | null) => void,
): string | null {
  if (chosen.element !== 'node') return 'Edges don’t open'
  const from = { workflow: artifact.ref, nodeId: chosen.id }
  const drill = nodeDrill(ws, index, artifact, chosen.index)
  switch (drill.kind) {
    case 'task':
      onOpen(drill.open, from)
      return null
    case 'step': {
      const jump = drill.step === null ? null : stepJump(ws, index, drill.step)
      if (jump === null) return 'This step has nothing to open'
      onOpen(jump.open, from)
      return null
    }
    case 'workflow':
      if (drill.open === null) return 'Its workflow isn’t in the workspace'
      onOpen(drill.open, from)
      return null
    case 'runtime':
      return 'This split picks its workflows at run time'
    case 'none': {
      const node = artifact.model?.kind === 'workflow' ? artifact.model.value.nodes[chosen.index] : undefined
      if (node?.type === 'GATEWAY') return 'Gateways don’t open'
      if (node?.type === 'START' || node?.type === 'END') return 'Start and end nodes don’t open'
      return 'This step has nothing to open'
    }
  }
}
