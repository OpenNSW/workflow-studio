import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { OpenedWorkspace } from '@/client/studioClient'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { WorkflowScreen } from '@/canvas/WorkflowScreen'

async function opened(): Promise<OpenedWorkspace> {
  const store = createMemoryStore({
    'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] }),
    'b/w.json': JSON.stringify({ id: 'w', nodes: [{ id: 'a', type: 'START' }], edges: [] }),
  })
  return { root: '/ws', selectedBundle: 'b', store, workspace: await openWorkspace(store) }
}

describe('WorkflowScreen', () => {
  it('shows the workflow under a breadcrumb that goes back to the bundle', async () => {
    const onBack = vi.fn()
    render(
      <Theme>
        <WorkflowScreen
          opened={await opened()}
          view={{ screen: 'workflow', ref: { bundle: 'b', kind: 'workflow', id: 'w', version: '' } }}
          onBack={onBack}
        />
      </Theme>,
    )
    expect(await screen.findByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'b' }))
    expect(onBack).toHaveBeenCalledOnce()
  })

  it('says so when the workflow is no longer in the workspace', async () => {
    render(
      <Theme>
        <WorkflowScreen
          opened={await opened()}
          view={{ screen: 'workflow', ref: { bundle: 'b', kind: 'workflow', id: 'gone', version: '' } }}
          onBack={() => undefined}
        />
      </Theme>,
    )
    expect(screen.getByText('This workflow is no longer in the workspace.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Workflow canvas' })).not.toBeInTheDocument()
  })
})
