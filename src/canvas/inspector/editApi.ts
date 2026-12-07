import type { EditOutcome, EditRefusal } from '@/domain/workflowEdit/ops'
import type { TemplateChoice } from '@/domain/workflowEdit/palette'
import type { EditorState } from '@/domain/workflowEdit/state'
import type { ElementKey } from '@/canvas/graph/selection'
import type { Workspace } from '@/domain/workspace'
import type { WorkspaceStore } from '@/domain/storage'
import type { WorkflowEditSeam } from '@/canvas/useWorkflowEditor'

/** What the inspector's fields call to edit the workflow. */
export interface InspectorEditApi {
  /** Applies an edit and records it; returns why it was refused, or null. */
  apply(op: (s: EditorState) => EditOutcome): EditRefusal | null
  /** Deletes a node or edge and moves focus to a neighbour. */
  remove(element: 'node' | 'edge', index: number): void
  /** The templates a TASK node of this workflow's level can name. */
  templateChoices: readonly TemplateChoice[]
  nodeIds: readonly string[]
  /** The nodes and edges a collapsed region hides; they can't be deleted from the inspector. */
  hidden: ReadonlySet<ElementKey>
  /** The layout file's `regions` isn't a list, so region names can't be edited. */
  regionsReadOnly: boolean
  seam: WorkflowEditSeam
  /** The workflow's path: fields carry it in `data-problem-target`, so a problem can find its field. */
  path?: string
  /** What "Create task" and "Create step" write against; without it the inspector offers neither. */
  create?: {
    /** The workspace as it is on disk, not the one the inspector previews. */
    workspace: Workspace
    store: WorkspaceStore
    onWorkspaceChange: (update: (current: Workspace) => Workspace) => void
  }
}
