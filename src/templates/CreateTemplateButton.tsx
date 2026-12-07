import { useState } from 'react'
import { Button, Text } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import type { OpenTarget } from '@/domain/drilldown'
import type { ReferenceIndex } from '@/domain/references'
import { createActionFor } from '@/domain/templates/create'
import type { Workspace } from '@/domain/workspace'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { CreateStepDialog, CreateTaskDialog } from '@/templates/CreateDialogs'

export interface CreateTemplateButtonProps {
  /** The workspace the inspector previews, which holds the editor's unsaved edits. */
  workspace: Workspace
  index: ReferenceIndex
  /** The workflow as the editor shows it. */
  workflow: Artifact
  nodeIndex: number
  edit: InspectorEditApi
  /** Opens what was created; the origin is the node. */
  onOpen?: (t: OpenTarget) => void
}

/**
 * "Create task" or "Create step" for a `TASK` node that has no usable template, as `createActionFor` decides; nothing for
 * any other node, or when the inspector has no write access.
 */
export function CreateTemplateButton({
  workspace,
  index,
  workflow,
  nodeIndex,
  edit,
  onOpen,
}: CreateTemplateButtonProps) {
  const [open, setOpen] = useState(false)
  const action = createActionFor(workspace, index, workflow, nodeIndex)
  const { create } = edit
  if (action === null || create === undefined) return null
  const label = action === 'task' ? 'Create task' : 'Create step'
  const dialog = {
    workspace: create.workspace,
    workflow,
    nodeIndex,
    seam: edit.seam,
    store: create.store,
    onWorkspaceChange: create.onWorkspaceChange,
    onClose: () => setOpen(false),
  }
  return (
    <div className="flex flex-col items-start gap-1">
      <Text size="1" color="gray">
        {action === 'task'
          ? 'This node names no task template that exists.'
          : 'This node names no step template that exists.'}
      </Text>
      <Button size="2" variant="soft" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open &&
        (action === 'task' ? (
          <CreateTaskDialog {...dialog} onCreated={(target) => onOpen?.(target)} />
        ) : (
          <CreateStepDialog {...dialog} onCreated={(ref) => onOpen?.({ screen: 'template', ref, edit: true })} />
        ))}
    </div>
  )
}
