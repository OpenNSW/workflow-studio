import { Heading, Text } from '@radix-ui/themes'
import type { OpenedWorkspace } from '@/client/studioClient'
import { findArtifact } from '@/domain/workspace'
import { WorkflowView } from '@/canvas/WorkflowView'
import { Breadcrumbs } from '@/workspace/Breadcrumbs'
import type { StudioView } from '@/workspace/viewStack'

export interface WorkflowScreenProps {
  opened: OpenedWorkspace
  view: Extract<StudioView, { screen: 'workflow' }>
  onBack: () => void
}

/** A workflow with its breadcrumb under the studio header; `onBack` returns to the workspace screen. */
export function WorkflowScreen({ opened, view, onBack }: WorkflowScreenProps) {
  const artifact = findArtifact(opened.workspace, view.ref)
  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center gap-6 border-b border-(--gray-a5) bg-(--color-panel-solid) px-5 py-2.5">
        <Heading size="3">Workflow Studio</Heading>
        <Breadcrumbs crumbs={[{ label: view.ref.bundle, onActivate: onBack }, { label: view.ref.id }]} />
      </header>
      <main className="min-h-0 flex-1">
        {artifact ? (
          <WorkflowView key={artifact.path} workspace={opened.workspace} store={opened.store} artifact={artifact} />
        ) : (
          <div className="p-6">
            <Text color="gray">This workflow is no longer in the workspace.</Text>
          </div>
        )}
      </main>
    </div>
  )
}
