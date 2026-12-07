import { useMemo, type ReactNode } from 'react'
import { Callout, Text } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import { linkState, notFoundMessage, referenceAt, targetOf, type OpenTarget } from '@/domain/drilldown'
import { buildReferenceIndex } from '@/domain/references'
import type { WorkspaceStore } from '@/domain/storage'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { CanvasShell } from '@/canvas/CanvasShell'
import { usePanelTab } from '@/canvas/usePanelTab'
import { WorkflowView } from '@/canvas/WorkflowView'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { LoadErrorNote } from '@/task/LoadErrorNote'
import { RenderConfigSummary } from '@/task/RenderConfigSummary'
import { TaskTemplatePanel } from '@/task/TaskTemplatePanel'
import type { PanelTab, PanelTabId } from '@/ui/SidePanel'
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
  /** The panel tab shown, with `onTabChange`; the view keeps its own without them. */
  tab?: PanelTabId
  onTabChange?: (tab: PanelTabId) => void
  /** The workspace the task is in; see `WorkflowViewProps`. */
  workspaceRoot?: string
  onOpen: (t: OpenTarget, from: ViewOrigin | null) => void
  autoFocus?: boolean
  /** Makes the task-level workflow editable; see `WorkflowViewProps`. */
  onWorkspaceChange?: (update: (current: Workspace) => Workspace) => void
}

function Problem({
  children,
  alert = false,
  color = alert ? 'red' : 'amber',
}: {
  children: ReactNode
  alert?: boolean
  /** Red for what can't load, amber for what only warns. */
  color?: 'red' | 'amber'
}) {
  return (
    <Callout.Root color={color} size="1" role={alert ? 'alert' : undefined}>
      <Callout.Icon>
        <ExclamationTriangleIcon />
      </Callout.Icon>
      <Text as="div" size="2" className="min-w-0">
        {children}
      </Text>
    </Callout.Root>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 py-8">{children}</div>
}

/**
 * A task template and its task-level workflow: the workflow as a canvas, and in the side panel a Task tab with the
 * template's fields and links and a summary of its render config, beside the workflow's own tabs. The workflow is
 * editable when `onWorkspaceChange` is given; nothing else here writes to the workspace.
 */
export function TaskView({
  workspace,
  store,
  bundle,
  templateId,
  kinds,
  selection,
  onSelectionChange,
  tab,
  onTabChange,
  workspaceRoot,
  onOpen,
  autoFocus,
  onWorkspaceChange,
}: TaskViewProps) {
  const [shownTab, setShownTab] = usePanelTab(tab, onTabChange, 'task')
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

  const panel = (
    <aside aria-label="Task" className="flex flex-col gap-5 p-5">
      <TaskTemplatePanel
        workspace={workspace}
        index={index}
        template={template}
        onEdit={onWorkspaceChange && (() => onOpen({ screen: 'template', ref: template.ref, edit: true }, null))}
        onOpen={(target) => onOpen(target, null)}
      />
      {render?.state === 'resolved' && (
        <RenderConfigSummary
          workspace={workspace}
          index={index}
          renderConfig={render.artifact}
          onOpen={(target) => onOpen(target, null)}
          onEdit={
            onWorkspaceChange && (() => onOpen({ screen: 'template', ref: render.artifact.ref, edit: true }, null))
          }
        />
      )}
      {render?.state === 'broken' && (
        <div className="flex flex-col gap-2">
          <Text size="1" color="gray" weight="medium">
            Render config
          </Text>
          <Problem color="red">
            <LoadErrorNote artifact={render.artifact} />
          </Problem>
        </div>
      )}
    </aside>
  )
  const taskTab: PanelTab = { id: 'task', label: 'Task', content: panel }

  if (!workflow) {
    return (
      <>
        <CanvasShell
          canvas={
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
          }
          tabs={[taskTab]}
          tab={shownTab}
          onTabChange={setShownTab}
        />
      </>
    )
  }
  return (
    <>
      <WorkflowView
        key={workflow.path}
        workspace={workspace}
        store={store}
        artifact={workflow}
        selection={selection}
        onSelectionChange={onSelectionChange}
        tab={shownTab}
        onTabChange={setShownTab}
        extraTabs={[taskTab]}
        workspaceRoot={workspaceRoot}
        onOpen={onOpen}
        autoFocus={autoFocus}
        shownBy={template.ref}
        onWorkspaceChange={onWorkspaceChange}
      />
    </>
  )
}
