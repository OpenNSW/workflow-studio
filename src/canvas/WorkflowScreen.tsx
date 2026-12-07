import { Heading, Text } from '@radix-ui/themes'
import type { OpenedWorkspace } from '@/client/studioClient'
import type { OpenTarget } from '@/domain/drilldown'
import { findArtifact } from '@/domain/workspace'
import { WorkflowView } from '@/canvas/WorkflowView'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { TaskView } from '@/task/TaskView'
import { Breadcrumbs, type Crumb } from '@/workspace/Breadcrumbs'
import { assertNever, type ArtifactView, type ViewOrigin } from '@/workspace/viewStack'

export interface WorkflowScreenProps {
  opened: OpenedWorkspace
  view: ArtifactView
  crumbs: Crumb[]
  /** Moves focus into the canvas when the view first shows. */
  autoFocus?: boolean
  onOpen: (t: OpenTarget, from: ViewOrigin | null) => void
  onSelectionChange: (s: CanvasSelection) => void
}

/** A workflow, or a task and its workflow, under the studio header and a breadcrumb. */
export function WorkflowScreen({ opened, view, crumbs, autoFocus, onOpen, onSelectionChange }: WorkflowScreenProps) {
  const { workspace, store } = opened
  const selection = view.selection ?? null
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
            onOpen={onOpen}
            autoFocus={autoFocus}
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
            onOpen={onOpen}
            autoFocus={autoFocus}
          />
        ) : (
          <div className="p-6">
            <Text color="gray">This workflow is no longer in the workspace.</Text>
          </div>
        )
      }
      default:
        return assertNever(view)
    }
  }
  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center gap-6 border-b border-(--gray-a5) bg-(--color-panel-solid) px-5 py-2.5">
        <Heading size="3">Workflow Studio</Heading>
        <Breadcrumbs crumbs={crumbs} />
      </header>
      <main className="min-h-0 flex-1">{body}</main>
    </div>
  )
}
