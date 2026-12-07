import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import { UnsavedGuardProvider } from '@/app/unsavedGuard'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { WorkflowView } from '@/canvas/WorkflowView'

const FILES: Record<string, string> = {
  'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] }),
  'b/w.json': JSON.stringify({
    id: 'w',
    nodes: [
      { id: 'a', type: 'START' },
      { id: 'z', type: 'END' },
    ],
    edges: [{ id: 'e', source_id: 'a', target_id: 'z' }],
  }),
}

async function show(files: Record<string, string>, editable: boolean) {
  const store = createMemoryStore(files)
  const workspace = await openWorkspace(store)
  const artifact = findArtifact(workspace, { bundle: 'b', kind: 'workflow', id: 'w' })
  if (!artifact) throw new Error('missing artifact')
  render(
    <Theme>
      <UnsavedGuardProvider>
        <WorkflowView
          workspace={workspace}
          store={store}
          artifact={artifact}
          onWorkspaceChange={editable ? vi.fn() : undefined}
        />
      </UnsavedGuardProvider>
    </Theme>,
  )
  await screen.findByRole('region', { name: 'Workflow canvas' })
}

describe('WorkflowView editing', () => {
  it('is an editor when it is given onWorkspaceChange', async () => {
    await show(FILES, true)
    expect(screen.getByRole('toolbar', { name: 'Workflow editing' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Add' }))
    expect(screen.getByRole('region', { name: 'Palette' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Selection' }))
    expect(screen.getByLabelText('Workflow name')).toBeInTheDocument()
  })

  it('stays read-only without it', async () => {
    await show(FILES, false)
    expect(screen.queryByRole('toolbar', { name: 'Workflow editing' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Add' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Palette' })).toBeNull()
  })

  it('says editing is off when the format config can’t be used, and stays read-only', async () => {
    await show({ ...FILES, '.prettierrc': '{' }, true)
    expect(screen.getByText(/Editing is off:/)).toBeInTheDocument()
    expect(screen.queryByRole('toolbar', { name: 'Workflow editing' })).toBeNull()
  })
})
