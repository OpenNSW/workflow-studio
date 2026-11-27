import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError, type WorkspaceStore } from '@/domain/storage'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { WorkflowView } from '@/canvas/WorkflowView'

describe('WorkflowView', () => {
  it('shows the load error with its path and position, and no canvas or inspector', async () => {
    const store = createMemoryStore({
      'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] }),
      'b/w.json': '{\n  "id": "w",\n  "nodes": [',
    })
    const workspace = await openWorkspace(store)
    const artifact = findArtifact(workspace, { bundle: 'b', kind: 'workflow', id: 'w' })
    if (!artifact) throw new Error('missing artifact')
    render(
      <Theme>
        <WorkflowView workspace={workspace} store={store} artifact={artifact} />
      </Theme>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent(artifact.loadError?.message ?? '?')
    expect(document.body.textContent).toContain('b/w.json')
    expect(document.body.textContent).toMatch(/line \d+/)
    expect(screen.queryByRole('region', { name: 'Workflow canvas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  })

  it('says so when the artifact is not a workflow', async () => {
    const store = createMemoryStore({
      'b/manifest.json': JSON.stringify({
        artifacts: [{ id: 't', kind: 'task_template', version: '', path: 't.json' }],
      }),
      'b/t.json': JSON.stringify({ id: 't' }),
    })
    const workspace = await openWorkspace(store)
    const artifact = findArtifact(workspace, { bundle: 'b', kind: 'task_template', id: 't' })
    if (!artifact) throw new Error('missing artifact')
    render(
      <Theme>
        <WorkflowView workspace={workspace} store={store} artifact={artifact} />
      </Theme>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('not a workflow')
  })

  const FILES = {
    'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'dir/w.json' }] }),
    'b/dir/w.json': JSON.stringify({
      id: 'w',
      nodes: [
        { id: 'a', type: 'START' },
        { id: 'z', type: 'END' },
      ],
      edges: [{ id: 'e', source_id: 'a', target_id: 'z' }],
    }),
  }

  it('names the layout file and uses the automatic layout when reading it throws', async () => {
    const store = createMemoryStore(FILES)
    const workspace = await openWorkspace(store)
    const failing: WorkspaceStore = {
      listBundles: () => store.listBundles(),
      applyChange: (change) => store.applyChange(change),
      read: () => Promise.reject(new StudioError('io', 'disk gone')),
    }
    const artifact = findArtifact(workspace, { bundle: 'b', kind: 'workflow', id: 'w' })
    if (!artifact) throw new Error('missing artifact')
    render(
      <Theme>
        <WorkflowView workspace={workspace} store={failing} artifact={artifact} />
      </Theme>,
    )
    const notice = await screen.findByText(/automatic layout/i)
    expect(notice).toHaveTextContent('b/dir/.layout/w.layout')
    expect(notice).toHaveTextContent('disk gone')
    expect(await screen.findByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeInTheDocument()
  })

  it('reads the layout once per path and etag, not once per render', async () => {
    const store = createMemoryStore(FILES)
    const workspace = await openWorkspace(store)
    const read = vi.spyOn(store, 'read')
    const artifact = findArtifact(workspace, { bundle: 'b', kind: 'workflow', id: 'w' })
    if (!artifact) throw new Error('missing artifact')
    const view = (a: typeof artifact) => (
      <Theme>
        <WorkflowView workspace={workspace} store={store} artifact={a} />
      </Theme>
    )
    const { rerender } = render(view(artifact))
    await screen.findByRole('region', { name: 'Workflow canvas' })
    rerender(view({ ...artifact }))
    rerender(view({ ...artifact }))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    rerender(view({ ...artifact, source: artifact.source && { ...artifact.source, etag: 'changed' } }))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  })
})
