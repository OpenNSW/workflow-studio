// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), npqs_visual_sample_draw/workflow.json, changed
// in the memory store between renders the way an edit in #5 would change the definition.
import { describe, expect, it } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { openWorkspace, type Workspace } from '@/domain/workspace'
import type { MemoryStore } from '@/domain/memoryStore'
import { WorkflowView } from '@/canvas/WorkflowView'
import {
  findCanvas,
  inspector,
  loadFixture,
  node,
  textOf,
  waitForNodes,
  workflowArtifact,
} from '@/test/acceptance/canvasApp'

const WF = 'npqs/npqs_visual_sample_draw/workflow.json'
const NAME = 'NPQS Draw Sample (Visual Inspection)'

function view(workspace: Workspace, store: MemoryStore) {
  const artifact = workflowArtifact(workspace, 'npqs', 'npqs_visual_sample_draw')
  return (
    <Theme>
      <WorkflowView workspace={workspace} store={store} artifact={artifact} />
    </Theme>
  )
}

async function changeDefinition(
  store: MemoryStore,
  edit: (wf: { nodes: { id: string }[]; edges: { id: string }[] }) => void,
): Promise<Workspace> {
  const wf = JSON.parse(store.files()[WF]) as { nodes: { id: string }[]; edges: { id: string }[] }
  edit(wf)
  store.setFile(WF, JSON.stringify(wf, null, 2) + '\n')
  return openWorkspace(store)
}

describe('AT-D1: a stale selection is dropped on re-render, never moved to another entry', () => {
  it('AT-D1: removing a node before the selected one shows the workflow view, not the node now at that index', async () => {
    const { store, workspace } = await loadFixture('workspace-npqs')
    const user = userEvent.setup()
    const { rerender } = render(view(workspace, store))
    const canvas = await findCanvas()
    await waitForNodes(canvas, 'TASK review_application')

    await user.click(node(canvas, 'TASK review_application'))
    const panel = inspector()
    await waitFor(() => expect(textOf(panel)).toContain('npqs-visual-sample-draw--review'))
    expect(textOf(panel)).not.toContain(NAME)

    const changed = await changeDefinition(store, (wf) => {
      wf.nodes.splice(0, 1)
      wf.edges.splice(0, 1)
    })
    rerender(view(changed, store))
    await waitFor(() => expect(textOf(inspector())).toContain(NAME))
    expect(textOf(inspector())).not.toMatch(/\bEND\b/)
  })

  it('AT-D1: the same index with another id shows the workflow view', async () => {
    const { store, workspace } = await loadFixture('workspace-npqs')
    const user = userEvent.setup()
    const { rerender } = render(view(workspace, store))
    const canvas = await findCanvas()
    await waitForNodes(canvas, 'TASK review_application')

    await user.click(node(canvas, 'TASK review_application'))
    await waitFor(() => expect(textOf(inspector())).toContain('npqs-visual-sample-draw--review'))

    const changed = await changeDefinition(store, (wf) => {
      wf.nodes[1].id = 'review_renamed'
    })
    rerender(view(changed, store))
    await waitFor(() => expect(textOf(inspector())).toContain(NAME))
    expect(textOf(inspector())).not.toContain('review_renamed')
  })
})
