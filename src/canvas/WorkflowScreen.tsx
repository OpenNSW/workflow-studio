import { Button, Text } from '@radix-ui/themes'
import type { OpenedWorkspace } from '@/client/studioClient'
import type { OpenTarget } from '@/domain/drilldown'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { WorkflowView } from '@/canvas/WorkflowView'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { TaskView } from '@/task/TaskView'
import { AppHeader } from '@/ui/AppHeader'
import { TemplateView } from '@/templates/TemplateView'
import { Breadcrumbs, type Crumb } from '@/workspace/Breadcrumbs'
import type { PanelTabId } from '@/ui/SidePanel'
import { assertNever, type ArtifactView, type ViewOrigin } from '@/workspace/viewStack'

export interface WorkflowScreenProps {
  opened: OpenedWorkspace
  view: ArtifactView
  crumbs: Crumb[]
  /** Set when the view is in another bundle than the one the trail started in: the note to show and the way back. */
  crossing?: { text: string; backLabel: string; onBack: () => void } | null
  /** Moves focus into the canvas when the view first shows. */
  autoFocus?: boolean
  onOpen: (t: OpenTarget, from: ViewOrigin | null) => void
  onSelectionChange: (s: CanvasSelection) => void
  onTabChange?: (tab: PanelTabId) => void
  /** Makes the view's workflow editable; the update turns the app's workspace into the one after a save. */
  onWorkspaceChange?: (update: (current: Workspace) => Workspace) => void
  /** Whether the workflow and task views offer editing; without it they are read-only. Template screens show their fields read-only without it. */
  editing?: boolean
}

/** A workflow, or a task and its workflow, under the studio header and a breadcrumb. */
export function WorkflowScreen({
  opened,
  view,
  crumbs,
  crossing = null,
  autoFocus,
  onOpen,
  onSelectionChange,
  onTabChange,
  onWorkspaceChange,
  editing = true,
}: WorkflowScreenProps) {
  const editable = editing ? onWorkspaceChange : undefined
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
            onWorkspaceChange={editable}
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
            onWorkspaceChange={editable}
          />
        ) : (
          <div className="p-6">
            <Text color="gray">This workflow is no longer in the workspace.</Text>
          </div>
        )
      }
      case 'template':
        return (
          <TemplateView opened={opened} target={view.ref} onWorkspaceChange={onWorkspaceChange} readOnly={!editing} />
        )
      default:
        return assertNever(view)
    }
  }
  return (
    <div className="flex h-screen flex-col">
      <AppHeader>
        <Breadcrumbs crumbs={crumbs} />
      </AppHeader>
      {crossing !== null && (
        <div
          role="note"
          aria-label="Agency side"
          className="flex items-center justify-between gap-3 border-b border-l-4 border-b-(--gray-a5) border-l-(--accent-9) bg-(--gray-a2) px-5 py-2"
        >
          <Text size="2">{crossing.text}</Text>
          <Button size="1" variant="soft" onClick={crossing.onBack}>
            {crossing.backLabel}
          </Button>
        </div>
      )}
      <main className="min-h-0 flex-1">{body}</main>
    </div>
  )
}
