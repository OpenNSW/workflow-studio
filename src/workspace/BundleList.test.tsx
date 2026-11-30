import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, type Workspace } from '@/domain/workspace'
import { BundleList } from '@/workspace/BundleList'

function manifest(rows: Record<string, string>[]): string {
  return JSON.stringify({ artifacts: rows })
}

async function workspaceOf(files: Record<string, string>): Promise<Workspace> {
  return openWorkspace(createMemoryStore(files))
}

const WORKFLOW = JSON.stringify({ id: 'wf-1', nodes: [], edges: [] })

async function twoBundles(): Promise<Workspace> {
  return workspaceOf({
    'alpha/manifest.json': manifest([
      { id: 'wf-1', kind: 'workflow', version: '', path: 'a/workflow.json' },
      { id: 'form-1', kind: 'generic_template', version: '', path: 'a/form.json' },
      { id: 'tt-1', kind: 'task_template', version: '', path: 'a/tt.json' },
      { id: 'broken', kind: 'generic_template', version: '', path: 'a/broken.json' },
      { id: 'odd', kind: 'zzz_custom', version: '2', path: 'a/odd.json' },
    ]),
    'alpha/a/workflow.json': WORKFLOW,
    'alpha/a/form.json': '{ "schema": {} }',
    'alpha/a/tt.json': JSON.stringify({ id: 'tt-1' }),
    'alpha/a/broken.json': '{ "schema": ',
    'alpha/a/odd.json': '{}',
    'beta/manifest.json': manifest([{ id: 'wf-b', kind: 'workflow', version: '', path: 'w.json' }]),
    'beta/w.json': JSON.stringify({ id: 'wf-b', nodes: [], edges: [] }),
  })
}

describe('BundleList', () => {
  it('shows a heading per bundle and, in order, a heading per kind with its count', async () => {
    render(<BundleList workspace={await twoBundles()} selectedBundle="alpha" />)
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['alpha', 'beta'])
    const kinds = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent?.trim())
    expect(kinds).toEqual(['workflow 1', 'task_template 1', 'generic_template 2', 'zzz_custom 1', 'workflow 1'])
  })

  it('lists each artifact id with its path, and a version badge only when there is one', async () => {
    render(<BundleList workspace={await twoBundles()} selectedBundle="alpha" />)
    expect(screen.getByText('form-1')).toBeInTheDocument()
    expect(screen.getByText('alpha/a/form.json')).toBeInTheDocument()
    expect(screen.getByText('v2')).toBeInTheDocument()
    expect(screen.queryByText('v')).not.toBeInTheDocument()
  })

  it('shows a load error inside its own list item only', async () => {
    const workspace = await twoBundles()
    const message = workspace.bundles[0].artifacts.find((a) => a.ref.id === 'broken')?.loadError?.message
    expect(message).toContain('alpha/a/broken.json')
    render(<BundleList workspace={workspace} selectedBundle="alpha" />)
    const items = screen.getAllByRole('listitem')
    const withError = items.filter((li) => li.textContent?.includes(message ?? '?'))
    expect(withError).toHaveLength(1)
    expect(within(withError[0]).getByText('broken')).toBeInTheDocument()
  })

  it('expands the selected bundle and collapses the others', async () => {
    const { container } = render(<BundleList workspace={await twoBundles()} selectedBundle="beta" />)
    const [alpha, beta] = Array.from(container.querySelectorAll<HTMLDetailsElement>('details[data-bundle]'))
    expect(alpha.open).toBe(false)
    expect(beta.open).toBe(true)
  })

  it('expands a lone bundle when nothing is selected, and none of several', async () => {
    const lone = await workspaceOf({
      'solo/manifest.json': manifest([]),
    })
    const first = render(<BundleList workspace={lone} />)
    expect(first.container.querySelector<HTMLDetailsElement>('details[data-bundle]')?.open).toBe(true)
    first.unmount()
    const many = render(<BundleList workspace={await twoBundles()} />)
    expect(
      Array.from(many.container.querySelectorAll<HTMLDetailsElement>('details[data-bundle]')).map((d) => d.open),
    ).toEqual([false, false])
  })

  it('says so when a bundle has no artifacts, and when there are no bundles', async () => {
    const empty = await workspaceOf({ 'solo/manifest.json': manifest([]) })
    const first = render(<BundleList workspace={empty} selectedBundle="solo" />)
    expect(screen.getByText('This bundle has no artifacts yet.')).toBeInTheDocument()
    first.unmount()
    render(<BundleList workspace={await workspaceOf({})} />)
    expect(screen.getByText('This workspace has no bundles.')).toBeInTheDocument()
  })

  it('shows a manifest error under its bundle', async () => {
    const workspace = await workspaceOf({ 'bad/manifest.json': '{ nope' })
    render(<BundleList workspace={workspace} selectedBundle="bad" />)
    expect(screen.getByText(workspace.bundles[0].manifestError?.message ?? '?')).toBeInTheDocument()
    expect(screen.queryByText('This bundle has no artifacts yet.')).not.toBeInTheDocument()
  })

  it('groups an invalid manifest row under "invalid rows" and labels it by its path', async () => {
    const workspace = await workspaceOf({
      'b/manifest.json': manifest([{ id: '', kind: '', version: '', path: 'x/y.json' }]),
    })
    render(<BundleList workspace={workspace} selectedBundle="b" />)
    expect(screen.getByRole('heading', { level: 3, name: /^invalid rows/ })).toBeInTheDocument()
    expect(screen.getByText('x/y.json')).toBeInTheDocument()
  })

  it('shows an id mismatch warning beside its artifact', async () => {
    const workspace = await workspaceOf({
      'b/manifest.json': manifest([{ id: 'row-id', kind: 'workflow', version: '', path: 'w.json' }]),
      'b/w.json': JSON.stringify({ id: 'file-id', nodes: [], edges: [] }),
    })
    const warning = workspace.bundles[0].artifacts[0].warnings[0]?.message
    expect(warning).toBeTruthy()
    render(<BundleList workspace={workspace} selectedBundle="b" />)
    expect(within(screen.getByRole('listitem')).getByText(warning ?? '?')).toBeInTheDocument()
  })
})

describe('BundleList onSelect', () => {
  it('makes each workflow a button named by its id, and no other artifact', async () => {
    const onSelect = vi.fn()
    const workspace = await twoBundles()
    render(<BundleList workspace={workspace} selectedBundle="alpha" onSelect={onSelect} />)
    expect(screen.getByRole('button', { name: 'wf-1' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'form-1' })).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'wf-1' }))
    expect(onSelect).toHaveBeenCalledWith(workspace.bundles[0].artifacts[0])
  })

  it('adds the version to a versioned workflow’s name', async () => {
    const workspace = await workspaceOf({
      'a/manifest.json': manifest([{ id: 'wf', kind: 'workflow', version: '2', path: 'w.json' }]),
      'a/w.json': WORKFLOW,
    })
    render(<BundleList workspace={workspace} onSelect={() => undefined} />)
    expect(screen.getByRole('button', { name: 'wf v2' })).toBeInTheDocument()
  })

  it('offers a workflow that failed to load too', async () => {
    const workspace = await workspaceOf({
      'a/manifest.json': manifest([{ id: 'wf', kind: 'workflow', version: '', path: 'w.json' }]),
      'a/w.json': '{ "nodes": ',
    })
    render(<BundleList workspace={workspace} onSelect={() => undefined} />)
    expect(screen.getByRole('button', { name: 'wf' })).toBeInTheDocument()
  })

  it('shows plain ids when no onSelect is given', async () => {
    render(<BundleList workspace={await twoBundles()} selectedBundle="alpha" />)
    expect(screen.queryByRole('button', { name: 'wf-1' })).not.toBeInTheDocument()
  })

  it('lists workflows under a sub-heading per level with counts and who runs a task workflow', async () => {
    const task = JSON.stringify({ id: 'tt-1', workflow_id: 'wf-task' })
    const ws = await workspaceOf({
      'a/manifest.json': manifest([
        { id: 'wf-task', kind: 'workflow', version: '', path: 'wt.json' },
        { id: 'wf-x', kind: 'workflow', version: '', path: 'wx.json' },
        { id: 'tt-1', kind: 'task_template', version: '', path: 'tt.json' },
      ]),
      'a/wt.json': JSON.stringify({ id: 'wf-task', nodes: [], edges: [] }),
      'a/wx.json': JSON.stringify({ id: 'wf-x', nodes: [], edges: [] }),
      'a/tt.json': task,
    })
    render(<BundleList workspace={ws} />)
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent?.trim())).toEqual([
      'Macro workflows 1',
      'Task workflows 1',
    ])
    expect(screen.getByText('Run by task template tt-1')).toBeInTheDocument()
  })

  it('moves a workflow to its pinned group', async () => {
    const ws = await workspaceOf({
      'a/manifest.json': manifest([
        { id: 'wf-1', kind: 'workflow', version: '', path: 'w.json' },
        { id: 'tt-1', kind: 'task_template', version: '', path: 'tt.json' },
      ]),
      'a/w.json': WORKFLOW,
      'a/tt.json': JSON.stringify({ id: 'tt-1', workflow_id: 'wf-1' }),
    })
    const { rerender } = render(<BundleList workspace={ws} />)
    expect(screen.getByRole('heading', { level: 4 })).toHaveTextContent('Task workflows')
    rerender(<BundleList workspace={ws} pins={new Map([['a/w.json', 'macro' as const]])} />)
    expect(screen.getByRole('heading', { level: 4 })).toHaveTextContent('Macro workflows')
  })
})
