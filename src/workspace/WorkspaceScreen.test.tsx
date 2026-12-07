import { describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import { openWorkspace } from '@/domain/workspace'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import { WorkspaceScreen } from '@/workspace/WorkspaceScreen'

async function opened(files: Record<string, string>, root = '/ws', selectedBundle: string | null = null) {
  const store = createMemoryStore(files)
  return { root, selectedBundle, store, workspace: await openWorkspace(store) } satisfies OpenedWorkspace
}

const FILES = {
  'demo/manifest.json': JSON.stringify({
    artifacts: [{ id: 'wf-1', kind: 'workflow', version: '', path: 'w.json' }],
  }),
  'demo/w.json': JSON.stringify({ id: 'wf-1', nodes: [], edges: [] }),
}

function fakeClient(overrides: Partial<StudioClient> = {}): StudioClient {
  return {
    open: vi.fn(() => Promise.reject(new Error('open was not expected'))),
    create: vi.fn(() => Promise.reject(new Error('create was not expected'))),
    ...overrides,
  }
}

const LAYOUT_TASK = JSON.stringify({ schema: 'workflow-studio/layout@1', level: 'task', nodes: [] })

describe('WorkspaceScreen', () => {
  it('pre-fills the path from initialPath and does not open it by itself', () => {
    const client = fakeClient()
    render(<WorkspaceScreen client={client} initialPath="/Users/me/artifacts" />)
    expect(screen.getByLabelText('Directory')).toHaveValue('/Users/me/artifacts')
    expect(client.open).not.toHaveBeenCalled()
  })

  it('keeps Open disabled while the path is blank', () => {
    render(<WorkspaceScreen client={fakeClient()} />)
    expect(screen.getByRole('button', { name: 'Open workspace' })).toBeDisabled()
  })

  it('opens the typed path (trimmed) and shows the workspace root and bundles', async () => {
    const client = fakeClient({ open: vi.fn(async () => opened(FILES, '/home/me/ws', 'demo')) })
    const user = userEvent.setup()
    render(<WorkspaceScreen client={client} />)
    await user.type(screen.getByLabelText('Directory'), '  /home/me/ws/demo ')
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    expect(client.open).toHaveBeenCalledWith('/home/me/ws/demo')
    expect(await screen.findByText('/home/me/ws')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: /^demo\b/ })).toBeInTheDocument()
    expect(screen.getByText('wf-1')).toBeInTheDocument()
  })

  it('shows the error from a failed open and keeps the form', async () => {
    const client = fakeClient({
      open: vi.fn(() => Promise.reject(new StudioError('no_bundles', 'No bundles at the top of /x'))),
    })
    const user = userEvent.setup()
    render(<WorkspaceScreen client={client} initialPath="/x" />)
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No bundles at the top of /x')
    expect(screen.getByLabelText('Directory')).toHaveValue('/x')
    expect(screen.getByRole('button', { name: 'Open workspace' })).toBeEnabled()
  })

  it('shows a non-Error failure as text', async () => {
    const client = fakeClient({
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a rejection that is not an Error
      open: vi.fn(() => Promise.reject('boom')),
    })
    const user = userEvent.setup()
    render(<WorkspaceScreen client={client} initialPath="/x" />)
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('boom')
  })

  it('creates a workspace with the first bundle name, defaulting to main', async () => {
    const client = fakeClient({ create: vi.fn(async () => opened(FILES, '/new', 'demo')) })
    const user = userEvent.setup()
    render(<WorkspaceScreen client={client} />)
    await user.click(screen.getByRole('tab', { name: /New workspace/ }))
    expect(screen.getByLabelText('First bundle')).toHaveValue('main')
    await user.type(screen.getByLabelText('Directory'), '/new')
    await user.click(screen.getByRole('button', { name: 'Create workspace' }))
    expect(client.create).toHaveBeenCalledWith('/new', 'main')
    expect(await screen.findByText('/new')).toBeInTheDocument()
  })

  it('shows a create error such as a non-empty directory, and clears it when switching tabs', async () => {
    const client = fakeClient({
      create: vi.fn(() => Promise.reject(new StudioError('not_empty', '/new is not empty'))),
    })
    const user = userEvent.setup()
    render(<WorkspaceScreen client={client} />)
    await user.click(screen.getByRole('tab', { name: /New workspace/ }))
    await user.type(screen.getByLabelText('Directory'), '/new')
    await user.click(screen.getByRole('button', { name: 'Create workspace' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('/new is not empty')
    await user.click(screen.getByRole('tab', { name: /Existing workspace/ }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps Create disabled until a directory and a bundle name are given', async () => {
    const user = userEvent.setup()
    render(<WorkspaceScreen client={fakeClient()} />)
    await user.click(screen.getByRole('tab', { name: /New workspace/ }))
    const button = screen.getByRole('button', { name: 'Create workspace' })
    expect(button).toBeDisabled()
    await user.type(screen.getByLabelText('Directory'), '/new')
    expect(button).toBeEnabled()
    await user.clear(screen.getByLabelText('First bundle'))
    expect(button).toBeDisabled()
  })

  it('shows a banner when .prettierrc turns saving off', async () => {
    const result = await opened({ ...FILES, '.prettierrc': '{ nope' })
    const client = fakeClient({ open: vi.fn(() => Promise.resolve(result)) })
    const user = userEvent.setup()
    render(<WorkspaceScreen client={client} initialPath="/ws" />)
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    expect(await screen.findByText(/^Saving is off:/)).toBeInTheDocument()
  })

  it('goes back to the form with Switch workspace', async () => {
    const result = await opened(FILES)
    const client = fakeClient({ open: vi.fn(() => Promise.resolve(result)) })
    const user = userEvent.setup()
    render(<WorkspaceScreen client={client} initialPath="/ws" />)
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    await user.click(await screen.findByRole('button', { name: 'Switch workspace' }))
    expect(screen.getByRole('button', { name: 'Open workspace' })).toBeInTheDocument()
  })

  it('ignores a result that arrives after a newer request', async () => {
    let finishFirst: (o: OpenedWorkspace) => void = () => undefined
    const slow = new Promise<OpenedWorkspace>((resolve) => {
      finishFirst = resolve
    })
    const fast = await opened(FILES, '/fast')
    const open = vi.fn().mockReturnValueOnce(slow).mockReturnValueOnce(Promise.resolve(fast))
    const client = fakeClient({ open })
    const user = userEvent.setup()
    render(<WorkspaceScreen client={client} initialPath="/x" />)
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    expect(await screen.findByText('/fast')).toBeInTheDocument()
    finishFirst(await opened(FILES, '/slow'))
    await waitFor(() => expect(screen.queryByText('/slow')).not.toBeInTheDocument())
    expect(screen.getByText('/fast')).toBeInTheDocument()
  })

  it('reports the opened workspace to its parent and shows the one the parent holds', async () => {
    const result = await opened(FILES, '/home/me/ws', 'demo')
    const onOpenedChange = vi.fn()
    const user = userEvent.setup()
    const client = fakeClient({ open: vi.fn(() => Promise.resolve(result)) })
    const { rerender } = render(
      <WorkspaceScreen client={client} initialPath="/x" opened={null} onOpenedChange={onOpenedChange} />,
    )
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    await waitFor(() => expect(onOpenedChange).toHaveBeenCalledWith(result))
    expect(screen.queryByRole('button', { name: 'Switch workspace' })).not.toBeInTheDocument()

    rerender(<WorkspaceScreen client={client} opened={result} onOpenedChange={onOpenedChange} />)
    expect(screen.getByText('/home/me/ws')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Switch workspace' }))
    expect(onOpenedChange).toHaveBeenLastCalledWith(null)
  })

  it('passes onSelect to the bundle list', async () => {
    const result = await opened(FILES, '/ws', 'demo')
    const onSelect = vi.fn()
    render(<WorkspaceScreen client={fakeClient()} opened={result} onSelect={onSelect} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'wf-1' }))
    expect(onSelect).toHaveBeenCalledOnce()
  })

  it('shows the plugin catalogue on the Plugins tab and reloads descriptors into the opened workspace', async () => {
    const files = { ...FILES }
    const o = await opened(files, '/ws', 'demo')
    const onOpenedChange = vi.fn()
    const user = userEvent.setup()
    render(<WorkspaceScreen client={fakeClient()} opened={o} onOpenedChange={onOpenedChange} />)
    expect(screen.getByText('wf-1')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Plugins' }))
    expect(screen.getByRole('list', { name: 'Plugins' })).toBeInTheDocument()
    o.store.setFile(
      'plugins/NEW_ONE.json',
      JSON.stringify({
        schema: 'workflow-studio/plugin@1.0',
        taskType: 'NEW_ONE',
        title: 'New one',
        source: 's',
        mode: 'sync',
        outputNamespace: 'optional',
        properties: { type: 'object', properties: {} },
      }),
    )
    await user.click(screen.getByRole('button', { name: 'Reload plugins' }))
    await waitFor(() => expect(onOpenedChange).toHaveBeenCalled())
    const next = onOpenedChange.mock.calls[0][0] as OpenedWorkspace
    expect(next.workspace.plugins.entries.some((e) => e.descriptor.taskType === 'NEW_ONE')).toBe(true)
    expect(next.root).toBe('/ws')
  })

  describe('reloading descriptors while the workspace changes', () => {
    function gated(store: ReturnType<typeof createMemoryStore>) {
      let release: () => void = () => undefined
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      return {
        store: { ...store, listDescriptorFiles: () => gate.then(() => store.listDescriptorFiles()) },
        release,
      }
    }

    it('merges only the catalogue into the workspace as it is when the reload ends', async () => {
      const base = await opened(FILES, '/ws', 'demo')
      const { store, release } = gated(base.store)
      const start: OpenedWorkspace = { ...base, store }
      const onOpenedChange = vi.fn()
      const user = userEvent.setup()
      const { rerender } = render(
        <WorkspaceScreen client={fakeClient()} opened={start} onOpenedChange={onOpenedChange} />,
      )
      await user.click(screen.getByRole('tab', { name: 'Plugins' }))
      await user.click(screen.getByRole('button', { name: 'Reload plugins' }))
      const saved: OpenedWorkspace = { ...start, workspace: { ...start.workspace, bundles: [] } }
      rerender(<WorkspaceScreen client={fakeClient()} opened={saved} onOpenedChange={onOpenedChange} />)
      release()
      await waitFor(() => expect(onOpenedChange).toHaveBeenCalledOnce())
      const next = onOpenedChange.mock.calls[0][0] as OpenedWorkspace
      expect(next.workspace.bundles).toEqual([])
      expect(next.workspace.plugins).not.toBe(start.workspace.plugins)
    })

    it('does not reopen a workspace that was closed during the reload', async () => {
      const base = await opened(FILES, '/ws', 'demo')
      const { store, release } = gated(base.store)
      const start: OpenedWorkspace = { ...base, store }
      const onOpenedChange = vi.fn()
      const user = userEvent.setup()
      const { rerender } = render(
        <WorkspaceScreen client={fakeClient()} opened={start} onOpenedChange={onOpenedChange} />,
      )
      await user.click(screen.getByRole('tab', { name: 'Plugins' }))
      await user.click(screen.getByRole('button', { name: 'Reload plugins' }))
      rerender(<WorkspaceScreen client={fakeClient()} opened={null} onOpenedChange={onOpenedChange} />)
      release()
      await new Promise((r) => setTimeout(r, 20))
      expect(onOpenedChange).not.toHaveBeenCalled()
    })

    it('drops the result when a different workspace was opened during the reload', async () => {
      const base = await opened(FILES, '/ws', 'demo')
      const { store, release } = gated(base.store)
      const start: OpenedWorkspace = { ...base, store }
      const onOpenedChange = vi.fn()
      const user = userEvent.setup()
      const { rerender } = render(
        <WorkspaceScreen client={fakeClient()} opened={start} onOpenedChange={onOpenedChange} />,
      )
      await user.click(screen.getByRole('tab', { name: 'Plugins' }))
      await user.click(screen.getByRole('button', { name: 'Reload plugins' }))
      const other: OpenedWorkspace = { ...start, store: base.store }
      rerender(<WorkspaceScreen client={fakeClient()} opened={other} onOpenedChange={onOpenedChange} />)
      release()
      await new Promise((r) => setTimeout(r, 20))
      expect(onOpenedChange).not.toHaveBeenCalled()
    })
  })

  it('groups a workflow by its pinned level once the layout files are read', async () => {
    const files = {
      ...FILES,
      'demo/.layout/w.layout': JSON.stringify({ schema: 'workflow-studio/layout@1', level: 'task', nodes: [] }),
    }
    render(<WorkspaceScreen client={fakeClient()} opened={await opened(files)} />)
    expect(await screen.findByRole('heading', { level: 4, name: /Task workflows/ })).toBeInTheDocument()
  })

  it('warns when the level pins cannot be read and keeps the inferred grouping', async () => {
    const o = await opened(FILES)
    const store = { ...o.store, read: () => Promise.reject(new Error('server gone')) }
    render(<WorkspaceScreen client={fakeClient()} opened={{ ...o, store }} />)
    expect(await screen.findByText(/Couldn't read level pins: server gone/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 4, name: /Macro workflows/ })).toBeInTheDocument()
  })

  it('drops pins that arrive after the workspace was closed', async () => {
    const o = await opened(FILES)
    let release: () => void = () => {}
    const store = {
      ...o.store,
      read: () => new Promise<never[]>((resolve) => (release = () => resolve([]))),
    }
    const { unmount } = render(<WorkspaceScreen client={fakeClient()} opened={{ ...o, store }} />)
    unmount()
    release()
    await waitFor(() => expect(screen.queryByText(/level pins/)).not.toBeInTheDocument())
  })

  it('ignores the pins of a workspace that was replaced while they were being read', async () => {
    const pinned = { ...FILES, 'demo/.layout/w.layout': LAYOUT_TASK }
    const a = await opened(pinned)
    const b = await opened(FILES)
    let release: () => void = () => {}
    const heldRead = a.store.read.bind(a.store)
    const storeA = {
      ...a.store,
      read: (paths: string[]) =>
        new Promise<Awaited<ReturnType<typeof heldRead>>>((resolve) => (release = () => resolve(heldRead(paths)))),
    }
    const client = fakeClient()
    const { rerender } = render(<WorkspaceScreen client={client} opened={{ ...a, store: storeA }} />)
    rerender(<WorkspaceScreen client={client} opened={b} />)
    expect(await screen.findByRole('heading', { level: 4, name: /Macro workflows/ })).toBeInTheDocument()
    await act(async () => {
      release()
      await Promise.resolve()
    })
    expect(screen.getByRole('heading', { level: 4, name: /Macro workflows/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 4, name: /Task workflows/ })).not.toBeInTheDocument()
  })
})
