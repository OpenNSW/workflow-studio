// Carried from 21a's review 2: collapsing the region that holds the selected node clears the selection but keeps the
// panel on the tab it showed, even in a view whose cleared selection would otherwise go back to its Task tab. WorkflowView
// is rendered directly over a memory store, with a Task tab before its own and its tab and selection held by the test
// the way App holds them (the next tab comes from viewStack's tabAfterSelection for a task view).
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import { createMemoryStore, type MemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace, type Workspace } from '@/domain/workspace'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { WorkflowView } from '@/canvas/WorkflowView'
import type { PanelTabId } from '@/ui/SidePanel'
import { tabAfterSelection, type CanvasView } from '@/workspace/viewStack'
import { choosePanelTab, isSelectedTab, panelTab } from '@/test/acceptance/panelApp'

const WF = {
  id: 'w',
  name: 'Flow',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'fan', type: 'GATEWAY', gateway_type: 'BATCH_SPLIT', name: 'Per item' },
    { id: 'a', type: 'TASK', name: 'Alpha' },
    { id: 'b', type: 'TASK' },
    { id: 'merge', type: 'GATEWAY', gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 'fan' } },
    { id: 'end', type: 'END' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'fan' },
    { id: 'e1', source_id: 'fan', target_id: 'a' },
    { id: 'e2', source_id: 'fan', target_id: 'b' },
    { id: 'e3', source_id: 'a', target_id: 'merge' },
    { id: 'e4', source_id: 'b', target_id: 'merge' },
    { id: 'e5', source_id: 'merge', target_id: 'end' },
  ],
}

function Harness(props: {
  workspace: Workspace
  store: MemoryStore
  artifact: Artifact
  onTab: (t: PanelTabId) => void
}) {
  const [view, setView] = useState<CanvasView>({
    screen: 'task',
    bundle: 'b',
    templateId: 't',
    kinds: ['task_template'],
    tab: 'task',
  })
  return (
    <WorkflowView
      workspace={props.workspace}
      store={props.store}
      artifact={props.artifact}
      selection={view.selection ?? null}
      onSelectionChange={(next: CanvasSelection) =>
        setView((v) => ({ ...v, selection: next, tab: tabAfterSelection(v, next) }))
      }
      tab={view.tab}
      onTabChange={(tab) => {
        props.onTab(tab)
        setView((v) => ({ ...v, tab }))
      }}
      extraTabs={[{ id: 'task', label: 'Task', content: <p>The task</p> }]}
      workspaceRoot="/ws"
    />
  )
}

describe('Carried: collapse keeps the tab', () => {
  it('Carried: collapsing the selected split’s region clears the selection and the Selection tab stays', async () => {
    const store = createMemoryStore({
      'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] }),
      'b/w.json': `${JSON.stringify(WF, null, 2)}\n`,
    })
    const workspace = await openWorkspace(store)
    const artifact = findArtifact(workspace, { bundle: 'b', kind: 'workflow', id: 'w' })!
    const onTab = vi.fn()
    const user = userEvent.setup()
    render(
      <Theme>
        <Harness workspace={workspace} store={store} artifact={artifact} onTab={onTab} />
      </Theme>,
    )
    const canvas = await screen.findByRole('region', { name: 'Workflow canvas' })
    const fan = await waitFor(() => {
      const el = canvas.querySelector<HTMLElement>('[data-x][aria-label="GATEWAY fan"]')
      expect(el).not.toBeNull()
      return el!
    })
    await user.click(fan)
    choosePanelTab('Selection')
    expect(isSelectedTab(panelTab('Selection'))).toBe(true)
    const inspector = screen.getByRole('complementary', { name: 'Inspector' })
    await user.click(await within(inspector).findByRole('button', { name: 'Collapse region' }))
    await waitFor(() => expect(canvas.querySelector('[data-region="fan"]')).not.toBeNull())
    expect(isSelectedTab(panelTab('Selection'))).toBe(true)
    expect(isSelectedTab(panelTab('Task'))).toBe(false)
    expect(onTab).toHaveBeenLastCalledWith('selection')
    expect(within(screen.getByRole('complementary', { name: 'Inspector' })).queryByText('Alpha')).toBeNull()
  })
})
