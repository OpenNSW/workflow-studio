import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'

// The workflow screen's chunk fails to load.
vi.mock('@/canvas/WorkflowScreen', () => {
  throw new Error('chunk failed to download')
})

async function openedApp() {
  const store = createMemoryStore({
    'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] }),
    'b/w.json': JSON.stringify({ id: 'w', nodes: [], edges: [] }),
  })
  const opened: OpenedWorkspace = { root: '/ws', selectedBundle: 'b', store, workspace: await openWorkspace(store) }
  const client: StudioClient = {
    open: vi.fn(() => Promise.resolve(opened)),
    create: vi.fn(() => Promise.reject(new Error('unused'))),
  }
  const user = userEvent.setup()
  render(<App client={client} initialPath="/ws" />)
  await user.click(screen.getByRole('button', { name: 'Open workspace' }))
  await user.click(await screen.findByRole('button', { name: 'w' }))
  return user
}

describe('App when the workflow screen fails to load', () => {
  it('says so, with a retry and a way back, instead of a blank page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const user = await openedApp()
    expect(await screen.findByRole('alert')).toHaveTextContent('The workflow screen couldn’t load')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The workflow screen couldn’t load')
    await user.click(screen.getByRole('button', { name: 'Back to the workspace' }))
    await user.click(await screen.findByRole('button', { name: 'w' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The workflow screen couldn’t load')
    await user.click(screen.getByRole('button', { name: 'Back to the workspace' }))
    expect(await screen.findByRole('button', { name: 'w' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
