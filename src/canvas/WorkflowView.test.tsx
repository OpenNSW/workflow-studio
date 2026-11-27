import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import { createMemoryStore } from '@/domain/memoryStore'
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
})
