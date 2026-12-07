import { useMemo, type ReactNode } from 'react'
import { Callout, Text } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import { linkState, notFoundMessage, referenceAt, targetOf, type OpenTarget } from '@/domain/drilldown'
import { buildReferenceIndex } from '@/domain/references'
import type { WorkspaceStore } from '@/domain/storage'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { WorkflowView } from '@/canvas/WorkflowView'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { LoadErrorNote } from '@/task/LoadErrorNote'
import { RenderConfigSummary } from '@/task/RenderConfigSummary'
import { TaskTemplatePanel } from '@/task/TaskTemplatePanel'
import type { ViewOrigin } from '@/workspace/viewStack'

export interface TaskViewProps {
  workspace: Workspace
  store: WorkspaceStore
  bundle: string
  templateId: string
  /** What was looked for, for the not-found text. */
  kinds: readonly string[]
  /** The selection in the task-level workflow. */
  selection: CanvasSelection
  onSelectionChange: (s: CanvasSelection) => void
  onOpen: (t: OpenTarget, from: ViewOrigin | null) => void
  autoFocus?: boolean
  /** Makes the task-level workflow editable; see `WorkflowViewProps`. */
  onWorkspaceChange?: (update: (current: Workspace) => Workspace) => void
}

function Problem({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <Callout.Root color={alert ? 'red' : 'amber'} size="1" role={alert ? 'alert' : undefined}>
      <Callout.Icon>
        <ExclamationTriangleIcon />
      </Callout.Icon>
      <Callout.Text>{children}</Callout.Text>
    </Callout.Root>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 py-8">{children}</div>
}

/**
 * A task template beside its task-level workflow: the template's fields and links and a summary of its render config
 * on the left, the workflow as a canvas with its inspector on the right. The workflow is editable when
 * `onWorkspaceChange` is given; nothing else here writes to the workspace.
 */
export function TaskView({
  workspace,
  store,
  bundle,
  templateId,
  kinds,
  selection,
  onSelectionChange,
  onOpen,
  autoFocus,
  onWorkspaceChange,
}: TaskViewProps) {
  const index = useMemo(() => buildReferenceIndex(workspace), [workspace])
  const template =
    index.resolve(bundle, templateId, 'task_template') ??
    findArtifact(workspace, { bundle, kind: 'task_template', id: templateId })

  if (template === undefined) {
    return (
      <Centered>
        <Problem alert>{notFoundMessage(workspace, kinds, templateId, bundle)}</Problem>
      </Centered>
    )
  }
  if (template.loadError !== null) {
    return (
      <Centered>
        <Problem alert>
          <LoadErrorNote artifact={template} />
        </Problem>
      </Centered>
    )
  }
  if (template.model?.kind !== 'task_template') {
    return (
      <Centered>
        <Problem alert>{`${template.ref.id} is not a task template`}</Problem>
      </Centered>
    )
  }

  const workflowReference = referenceAt(index, template.ref, '/workflow_id')
  const workflow = workflowReference && targetOf(workspace, workflowReference)
  const renderReference = referenceAt(index, template.ref, '/render_config_id')
  const render = renderReference && linkState(workspace, renderReference)

  return (
    <div className="flex h-full min-h-0">
      <aside
        aria-label="Task"
        className="flex w-96 shrink-0 flex-col gap-6 overflow-y-auto border-r border-(--gray-a5) bg-(--color-panel-solid) p-5"
      >
        <TaskTemplatePanel workspace={workspace} index={index} template={template} />
        {render?.state === 'resolved' && (
          <RenderConfigSummary workspace={workspace} index={index} renderConfig={render.artifact} />
        )}
        {render?.state === 'broken' && (
          <div className="flex flex-col gap-2">
            <Text size="1" color="gray" weight="medium">
              Render config
            </Text>
            <Problem>
              <LoadErrorNote artifact={render.artifact} />
            </Problem>
          </div>
        )}
      </aside>
      <div className="min-w-0 flex-1">
        {workflow ? (
          <WorkflowView
            key={workflow.path}
            workspace={workspace}
            store={store}
            artifact={workflow}
            selection={selection}
            onSelectionChange={onSelectionChange}
            onOpen={onOpen}
            autoFocus={autoFocus}
            shownBy={template.ref}
            onWorkspaceChange={onWorkspaceChange}
          />
        ) : (
          <Centered>
            <Problem>
              {workflowReference
                ? notFoundMessage(
                    workspace,
                    workflowReference.targetKinds,
                    workflowReference.targetId,
                    workflowReference.targetBundle,
                  )
                : `${template.ref.id} names no workflow_id`}
            </Problem>
          </Centered>
        )}
      </div>
    </div>
  )
}
