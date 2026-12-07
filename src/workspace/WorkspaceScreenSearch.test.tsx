import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import type { Artifact } from '@/domain/artifacts/types'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import { WorkspaceScreen } from '@/workspace/WorkspaceScreen'

const FILES = {
  'tnsw/manifest.json': JSON.stringify({
    artifacts: [
      { id: 'cert-flow', kind: 'workflow', version: '', path: 'w.json' },
      { id: 'cert-step', kind: 'subtask_template', version: '', path: 's.json' },
      { id: 'broken', kind: 'workflow', version: '', path: 'broken.json' },
    ],
  }),
  'tnsw/w.json': JSON.stringify({ id: 'cert-flow', name: 'Issue a certificate', nodes: [], edges: [] }),
  'tnsw/s.json': JSON.stringify({ id: 'cert-step', task_type: 'USER_INPUT' }),
  'tnsw/broken.json': '{ "nodes": ',
  'npqs/manifest.json': JSON.stringify({
    artifacts: [{ id: 'npqs-cert', kind: 'task_template', version: '', path: 't.json' }],
  }),
  'npqs/t.json': JSON.stringify({ id: 'npqs-cert' }),
}

async function showScreen(onSelect = vi.fn()) {
  const store = createMemoryStore(FILES)
  const opened: OpenedWorkspace = { root: '/ws', selectedBundle: 'tnsw', store, workspace: await openWorkspace(store) }
  const client: StudioClient = {
    open: vi.fn(() => Promise.resolve(opened)),
    create: vi.fn(() => Promise.reject(new Error('create was not expected'))),
  }
  const user = userEvent.setup()
  render(<WorkspaceScreen client={client} initialPath="/ws" onSelect={onSelect} />)
  await user.click(screen.getByRole('button', { name: 'Open workspace' }))
  await screen.findByRole('navigation', { name: 'Bundles' })
  return { user, onSelect }
}

const searchBox = (): HTMLElement => screen.getByRole('textbox', { name: 'Search the workspace' })

describe('workspace search', () => {
  it('"/" and Mod+K focus the search box; "/" typed in a field stays in the field', async () => {
    const { user } = await showScreen()
    expect(searchBox()).not.toHaveFocus()
    await user.keyboard('/')
    expect(searchBox()).toHaveFocus()
    expect(searchBox()).toHaveValue('')
    searchBox().blur()
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true })
    expect(searchBox()).toHaveFocus()
    await user.type(searchBox(), 'a/b')
    expect(searchBox()).toHaveValue('a/b')
  })

  it('finds hits in every bundle and kind, says where each is, and Escape clears the search', async () => {
    const { user, onSelect } = await showScreen()
    await user.keyboard('/')
    await user.keyboard('cert')
    const results = screen.getByRole('region', { name: 'Search results' })
    expect(
      within(results)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['tnsw · Workflows 1', 'tnsw · Step templates 1', 'npqs · Task templates 1'])
    expect(within(results).getByText('3 results for “cert”')).toBeInTheDocument()
    await user.click(within(results).getByRole('button', { name: 'cert-step' }))
    expect((onSelect.mock.calls[0] as [Artifact])[0].ref.id).toBe('cert-step')
    searchBox().focus()
    await user.keyboard('{Escape}')
    expect(searchBox()).toHaveValue('')
    expect(screen.queryByRole('region', { name: 'Search results' })).toBeNull()
  })

  it('typing a search on the Plugins tab shows the results on the Artifacts tab', async () => {
    const { user } = await showScreen()
    await user.click(screen.getByRole('tab', { name: 'Plugins' }))
    await user.type(searchBox(), 'npqs')
    expect(screen.getByRole('tab', { name: 'Artifacts' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: 'Search results' })).toBeVisible()
  })
})

describe('problems chip', () => {
  it('counts the problems and lists them in a popover; a workflow opens from it', async () => {
    const { user, onSelect } = await showScreen()
    const chip = screen.getByRole('button', { name: '1 problem' })
    expect(screen.queryByRole('region', { name: 'Problems in this workspace' })).toBeNull()
    await user.click(chip)
    const region = await screen.findByRole('region', { name: 'Problems in this workspace' })
    expect(region).toHaveTextContent('1 artifact failed to load')
    await user.click(within(region).getByRole('button', { name: /\(workflow broken\)$/ }))
    expect((onSelect.mock.calls[0] as [Artifact])[0].ref.id).toBe('broken')
    expect(screen.queryByRole('region', { name: 'Problems in this workspace' })).toBeNull()
  })

  it('is absent when nothing is wrong', async () => {
    const store = createMemoryStore({ 'a/manifest.json': JSON.stringify({ artifacts: [] }) })
    const opened: OpenedWorkspace = { root: '/ws', selectedBundle: null, store, workspace: await openWorkspace(store) }
    const client: StudioClient = { open: vi.fn(() => Promise.resolve(opened)), create: vi.fn() }
    const user = userEvent.setup()
    render(<WorkspaceScreen client={client} initialPath="/ws" />)
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    await screen.findByRole('navigation', { name: 'Bundles' })
    expect(screen.queryByRole('button', { name: /problems?$/ })).toBeNull()
  })
})
