import { Heading, Text } from '@radix-ui/themes'
import type { OpenedWorkspace } from '@/client/studioClient'
import type { OpenTarget } from '@/domain/drilldown'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { WorkflowView } from '@/canvas/WorkflowView'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { TaskView } from '@/task/TaskView'
import { TemplateView } from '@/templates/TemplateView'
import { Breadcrumbs, type Crumb } from '@/workspace/Breadcrumbs'
import type { PanelTabId } from '@/ui/SidePanel'
import { assertNever, type ArtifactView, type ViewOrigin } from '@/workspace/viewStack'

export interface WorkflowScreenProps {
  opened: OpenedWorkspace
  view: ArtifactView
  crumbs: Crumb[]
  /** Moves focus into the canvas when the view first shows. */
  autoFocus?: boolean
  onOpen: (t: OpenTarget, from: ViewOrigin | null) => void
  onSelectionChange: (s: CanvasSelection) => void
  onTabChange?: (tab: PanelTabId) => void
  /** Makes the view's workflow editable; the update turns the app's workspace into the one after a save. */
  onWorkspaceChange?: (update: (current: Workspace) => Workspace) => void
}

/** A workflow, or a task and its workflow, under the studio header and a breadcrumb. */
export function WorkflowScreen({
  opened,
  view,
  crumbs,
  autoFocus,
  onOpen,
  onSelectionChange,
  onTabChange,
  onWorkspaceChange,
}: WorkflowScreenProps) {
  const { workspace, store } = opened
  const selection = view.screen === 'template' ? null : (view.selection ?? null)
  const body = screenBody()

  function screenBody() {
    switch (view.screen) {
      case 'task':
        return (
          <TaskView
            workspace={workspace}
            store={store}
            bundle={view.bundle}
            templateId={view.templateId}
            kinds={view.kinds}
            selection={selection}
            onSelectionChange={onSelectionChange}
            tab={view.tab}
            onTabChange={onTabChange}
            workspaceRoot={opened.root}
            onOpen={onOpen}
            autoFocus={autoFocus}
            onWorkspaceChange={onWorkspaceChange}
          />
        )
      case 'workflow': {
        const artifact = findArtifact(workspace, view.ref)
        return artifact ? (
          <WorkflowView
            key={artifact.path}
            workspace={workspace}
            store={store}
            artifact={artifact}
            selection={selection}
            onSelectionChange={onSelectionChange}
            tab={view.tab}
            onTabChange={onTabChange}
            workspaceRoot={opened.root}
            onOpen={onOpen}
            autoFocus={autoFocus}
            onWorkspaceChange={onWorkspaceChange}
          />
        ) : (
          <div className="p-6">
            <Text color="gray">This workflow is no longer in the workspace.</Text>
          </div>
        )
      }
      case 'template':
        return <TemplateView opened={opened} target={view.ref} onWorkspaceChange={onWorkspaceChange} />
      default:
        return assertNever(view)
    }
  }
  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center gap-6 border-b border-(--gray-a5) bg-(--color-panel-solid) px-5 py-2.5">
        <Heading size="3" className="shrink-0 whitespace-nowrap">
          Workflow Studio
        </Heading>
        <Breadcrumbs crumbs={crumbs} />
      </header>
      <main className="min-h-0 flex-1">{body}</main>
    </div>
  )
}
