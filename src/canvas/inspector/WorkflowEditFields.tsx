import { setWorkflowName } from '@/domain/workflowEdit/ops'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { CommitField } from '@/ui/CommitField'

/** The workflow's editable fields: its name. */
export function WorkflowEditFields({ definition, edit }: { definition: WorkflowDefinition; edit: InspectorEditApi }) {
  return (
    <CommitField
      key="workflow:0:name"
      label="Workflow name"
      caption="name"
      value={typeof definition.name === 'string' ? definition.name : ''}
      onCommit={(text) => edit.apply((s) => setWorkflowName(s, text))}
    />
  )
}
