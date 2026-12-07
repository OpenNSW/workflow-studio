import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { OpenedWorkspace } from '@/client/studioClient'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { WorkflowScreen, type WorkflowScreenProps } from '@/canvas/WorkflowScreen'

async function opened(): Promise<OpenedWorkspace> {
  const store = createMemoryStore({
    'b/manifest.json': JSON.stringify({
      artifacts: [
        { id: 'w', kind: 'workflow', version: '', path: 'w.json' },
        { id: 't', kind: 'task_template', version: '', path: 't.json' },
      ],
    }),
    'b/w.json': JSON.stringify({ id: 'w', nodes: [{ id: 'a', type: 'START' }], edges: [] }),
    'b/t.json': JSON.stringify({ id: 't', type: 'APPLICATION', workflow_id: 'w' }),
  })
  return { root: '/ws', selectedBundle: 'b', store, workspace: await openWorkspace(store) }
}

const noop = () => undefined

async function renderScreen(props: Partial<WorkflowScreenProps> & Pick<WorkflowScreenProps, 'view'>) {
  render(
    <Theme>
      <WorkflowScreen
        opened={await opened()}
        crumbs={[{ label: 'b' }]}
        onOpen={noop}
        onSelectionChange={noop}
        {...props}
      />
    </Theme>,
  )
}

const ref = (id: string) => ({ bundle: 'b', kind: 'workflow', id, version: '' })

describe('WorkflowScreen', () => {
  it('shows the workflow under the breadcrumb it is given', async () => {
    const onBack = vi.fn()
    await renderScreen({
      view: { screen: 'workflow', ref: ref('w') },
      crumbs: [{ label: 'b', onActivate: onBack }, { label: 'w' }],
    })
    expect(await screen.findByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'b' }))
    expect(onBack).toHaveBeenCalledOnce()
  })

  it('shows a task template beside its workflow', async () => {
    await renderScreen({ view: { screen: 'task', bundle: 'b', templateId: 't', kinds: ['task_template'] } })
    expect(await screen.findByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
    expect(await screen.findByRole('complementary', { name: 'Task' })).toBeInTheDocument()
  })

  it('hands the stored selection to the canvas', async () => {
    await renderScreen({
      view: { screen: 'workflow', ref: ref('w'), selection: { element: 'node', index: 0, id: 'a' } },
    })
    expect(await screen.findByRole('heading', { name: 'A' })).toBeInTheDocument()
  })

  it('says so when the workflow is no longer in the workspace', async () => {
    await renderScreen({ view: { screen: 'workflow', ref: ref('gone') } })
    expect(screen.getByText('This workflow is no longer in the workspace.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Workflow canvas' })).not.toBeInTheDocument()
  })
})
