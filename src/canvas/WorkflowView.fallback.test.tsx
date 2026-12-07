import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { WorkflowView } from '@/canvas/WorkflowView'

// A layout the router can't handle: it reports a failure, and gives the automatic layout, whenever stored positions are given.
vi.mock('@/canvas/graph/layout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/canvas/graph/layout')>()
  return {
    ...actual,
    layoutOrFallback: (...args: Parameters<typeof actual.layoutOrFallback>) => {
      if (args[1].size > 0) {
        return { layout: actual.layoutWorkflow(args[0], new Map(), args[2]), failure: 'router failed' }
      }
      return actual.layoutOrFallback(...args)
    },
  }
})

describe('WorkflowView when placing the nodes throws', () => {
  it('shows a notice, falls back to the automatic layout and keeps the canvas and inspector', async () => {
    const store = createMemoryStore({
      'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'd/w.json' }] }),
      'b/d/w.json': JSON.stringify({
        id: 'w',
        nodes: [
          { id: 'a', type: 'START' },
          { id: 'z', type: 'END' },
        ],
        edges: [{ id: 'e', source_id: 'a', target_id: 'z' }],
      }),
      'b/d/.layout/w.layout': JSON.stringify({ schema: 'workflow-studio/layout@1', nodes: [{ id: 'a', x: 0, y: 0 }] }),
    })
    const workspace = await openWorkspace(store)
    const artifact = findArtifact(workspace, { bundle: 'b', kind: 'workflow', id: 'w' })
    if (!artifact) throw new Error('missing artifact')
    render(
      <Theme>
        <WorkflowView workspace={workspace} store={store} artifact={artifact} />
      </Theme>,
    )
    expect(await screen.findByText(/automatic layout/i)).toHaveTextContent('router failed')
    expect(await screen.findByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeInTheDocument()
  })
})
