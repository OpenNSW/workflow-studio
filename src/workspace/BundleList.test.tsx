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
      { id: 'step-1', kind: 'subtask_template', version: '', path: 'a/step.json' },
      { id: 'render-1', kind: 'generic_template', version: '', path: 'a/render.json' },
      { id: 'broken', kind: 'generic_template', version: '', path: 'a/broken.json' },
      { id: 'odd', kind: 'zzz_custom', version: '2', path: 'a/odd.json' },
    ]),
    'alpha/a/workflow.json': WORKFLOW,
    'alpha/a/form.json': '{ "schema": {} }',
    'alpha/a/tt.json': JSON.stringify({ id: 'tt-1', render_config_id: 'render-1' }),
    'alpha/a/step.json': JSON.stringify({ id: 'step-1', task_type: 'USER_INPUT' }),
    'alpha/a/render.json': JSON.stringify({ title: 'Review the application', sections: {} }),
    'alpha/a/broken.json': '{ "schema": ',
    'alpha/a/odd.json': '{}',
    'beta/manifest.json': manifest([{ id: 'wf-b', kind: 'workflow', version: '', path: 'w.json' }]),
    'beta/w.json': JSON.stringify({ id: 'wf-b', nodes: [], edges: [] }),
  })
}

const tab = (name: RegExp): HTMLElement => screen.getByRole('tab', { name })
const kindButton = (kind: string, id: string): HTMLElement | null =>
  screen.queryAllByRole('button').find((b) => b.dataset.artifactKind === kind && b.dataset.artifactId === id) ?? null

describe('BundleList rail', () => {
  it('names each bundle once in the rail, as a heading, with its artifact count', async () => {
    render(<BundleList workspace={await twoBundles()} selectedBundle="alpha" />)
    const rail = screen.getByRole('navigation', { name: 'Bundles' })
    expect(
      within(rail)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toEqual([expect.stringMatching(/^alpha 1 can’t load, 7$/), expect.stringMatching(/^beta\s*1$/)])
    expect(screen.getAllByText('alpha')).toHaveLength(1)
  })

  it('shows the selected bundle, and the first one when nothing is selected', async () => {
    const ws = await twoBundles()
    const first = render(<BundleList workspace={ws} selectedBundle="beta" />)
    expect(document.querySelector('[data-bundle="beta"]')).toHaveAttribute('aria-current', 'true')
    expect(document.querySelector('[data-bundle="alpha"]')).not.toHaveAttribute('aria-current')
    expect(document.querySelector('[data-bundle-panel]')).toHaveAttribute('data-bundle-panel', 'beta')
    first.unmount()
    render(<BundleList workspace={ws} />)
    expect(document.querySelector('[data-bundle-panel]')).toHaveAttribute('data-bundle-panel', 'alpha')
  })

  it('switches bundle on a click, and moves between bundles with the arrow keys', async () => {
    const user = userEvent.setup()
    render(<BundleList workspace={await twoBundles()} selectedBundle="alpha" />)
    await user.click(document.querySelector<HTMLElement>('[data-bundle="beta"]')!)
    expect(document.querySelector('[data-bundle-panel]')).toHaveAttribute('data-bundle-panel', 'beta')
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(document.querySelector('[data-bundle="alpha"]'))
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(document.querySelector('[data-bundle="beta"]'))
  })

  it('marks a bundle with a problem with a dot and says what is wrong to a screen reader', async () => {
    render(<BundleList workspace={await twoBundles()} selectedBundle="alpha" />)
    const alpha = document.querySelector<HTMLElement>('[data-bundle="alpha"]')!
    expect(alpha).toHaveTextContent('1 can’t load')
    expect(alpha).toHaveAttribute('title', '1 can’t load')
    expect(document.querySelector('[data-bundle="beta"]')).not.toHaveAttribute('title')
  })
})

describe('BundleList kind tabs', () => {
  it('offers a tab per kind with friendly names and counts, Workflows first and selected', async () => {
    render(<BundleList workspace={await twoBundles()} selectedBundle="alpha" />)
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent)
    expect(tabs).toEqual(['Workflows 1', 'Task templates 1', 'Step templates 1', 'Render configs 1', 'Other files 3'])
    expect(tab(/^Workflows/)).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByText('task_template')).toBeNull()
    expect(screen.queryByText('subtask_template')).toBeNull()
  })

  it('shows the rows of the chosen tab, and moves between tabs with the arrow keys', async () => {
    const user = userEvent.setup()
    render(<BundleList workspace={await twoBundles()} selectedBundle="alpha" onSelect={vi.fn()} />)
    expect(kindButton('subtask_template', 'step-1')).toBeNull()
    await user.click(tab(/^Step templates/))
    expect(kindButton('subtask_template', 'step-1')).toBeVisible()
    expect(kindButton('workflow', 'wf-1')).toBeNull()
    await user.keyboard('{ArrowRight}')
    expect(tab(/^Render configs/)).toHaveAttribute('aria-selected', 'true')
    expect(tab(/^Render configs/)).toHaveFocus()
    await user.keyboard('{Home}')
    expect(tab(/^Workflows/)).toHaveAttribute('aria-selected', 'true')
  })

  it('lists forms, other templates and unknown kinds under Other files by category, with no button', async () => {
    const user = userEvent.setup()
    render(<BundleList workspace={await twoBundles()} selectedBundle="alpha" onSelect={vi.fn()} />)
    await user.click(tab(/^Other files/))
    const panel = screen.getByRole('tabpanel')
    expect(
      within(panel)
        .getAllByRole('heading', { level: 4 })
        .map((h) => h.textContent),
    ).toEqual(['Forms 1', 'Other templates 1', 'zzz_custom 1'])
    expect(within(panel).queryAllByRole('button')).toEqual([])
    const form = screen.getByText('form-1').closest('li')!
    expect(within(form).getByText('Shown in the preview of the render configs that use it.')).toBeInTheDocument()
    expect(form.firstElementChild).toHaveAttribute('title', 'Shown in the preview of the render configs that use it.')
  })

  it('says so when a bundle has no artifacts, and when there are no bundles', async () => {
    const onNewWorkflow = vi.fn()
    const empty = await workspaceOf({ 'solo/manifest.json': manifest([]) })
    const first = render(<BundleList workspace={empty} selectedBundle="solo" onNewWorkflow={onNewWorkflow} />)
    expect(screen.getByText('This bundle has no artifacts yet.')).toBeInTheDocument()
    expect(screen.queryByRole('tablist')).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'New workflow' }))
    expect(onNewWorkflow).toHaveBeenCalledWith('solo')
    first.unmount()
    render(<BundleList workspace={await workspaceOf({})} />)
    expect(screen.getByText('This workspace has no bundles.')).toBeInTheDocument()
  })

  it('shows a manifest error in its bundle', async () => {
    const workspace = await workspaceOf({ 'bad/manifest.json': '{ nope' })
    render(<BundleList workspace={workspace} selectedBundle="bad" />)
    expect(screen.getByText(workspace.bundles[0].manifestError?.message ?? '?')).toBeInTheDocument()
    expect(screen.queryByText('This bundle has no artifacts yet.')).not.toBeInTheDocument()
  })

  it('groups an invalid manifest row under "Invalid rows" and labels it by its path', async () => {
    const workspace = await workspaceOf({
      'b/manifest.json': manifest([{ id: '', kind: '', version: '', path: 'x/y.json' }]),
    })
    render(<BundleList workspace={workspace} selectedBundle="b" />)
    expect(screen.getByRole('heading', { level: 4, name: /^Invalid rows/ })).toBeInTheDocument()
    expect(screen.getAllByText('x/y.json').length).toBeGreaterThan(0)
  })
})

describe('BundleList rows', () => {
  it('is one line: the title, the id when it differs, and the details in a card that describes the button', async () => {
    const ws = await workspaceOf({
      'a/manifest.json': manifest([
        { id: 'wf', kind: 'workflow', version: '3', path: 'p/w.json' },
        { id: 'tt', kind: 'task_template', version: '', path: 'p/tt.json' },
      ]),
      'a/p/w.json': JSON.stringify({ id: 'wf', name: 'Export permit', nodes: [], edges: [] }),
      'a/p/tt.json': JSON.stringify({ id: 'tt', workflow_id: 'wf' }),
    })
    render(<BundleList workspace={ws} onSelect={vi.fn()} listState={{ query: '', taskGroupsOpen: new Set(['a']) }} />)
    const button = screen.getByRole('button', { name: 'Export permit, wf v3' })
    expect(button).toHaveTextContent(/^Export permit\s*wf\s*Task$/)
    const card = document.getElementById(button.getAttribute('aria-describedby')!)!
    expect(card).toHaveAttribute('role', 'tooltip')
    expect(card).toHaveTextContent('a/p/w.json')
    expect(card).toHaveTextContent('v3')
    expect(card).toHaveTextContent('Run by task template tt')
    expect(button).not.toHaveTextContent('a/p/w.json')
    expect(button).not.toHaveTextContent('Run by')
  })

  it('titles a task template by its render config and a render config by its title', async () => {
    const user = userEvent.setup()
    render(<BundleList workspace={await twoBundles()} selectedBundle="alpha" onSelect={vi.fn()} />)
    await user.click(tab(/^Task templates/))
    expect(screen.getByRole('button', { name: 'Review the application, tt-1' })).toBeVisible()
    await user.click(tab(/^Render configs/))
    expect(screen.getByRole('button', { name: 'Review the application, render-1' })).toBeVisible()
    await user.click(tab(/^Step templates/))
    expect(screen.getByRole('button', { name: 'step-1' })).toBeVisible()
  })

  it('shows a load error under its own row only, in plain words', async () => {
    const workspace = await twoBundles()
    const message = workspace.bundles[0].artifacts.find((a) => a.ref.id === 'broken')?.loadError?.message
    expect(message).toContain('alpha/a/broken.json')
    render(<BundleList workspace={workspace} selectedBundle="alpha" />)
    const items = screen.getAllByRole('listitem', { hidden: true }).filter((li) => li.dataset.artifactPath)
    const withError = items.filter((li) => li.textContent?.includes(message ?? '?'))
    expect(withError).toHaveLength(1)
    expect(within(withError[0]).getByText('broken')).toBeInTheDocument()
  })

  it('counts warnings on the row and lists them in its card', async () => {
    const workspace = await workspaceOf({
      'b/manifest.json': manifest([{ id: 'row-id', kind: 'workflow', version: '', path: 'w.json' }]),
      'b/w.json': JSON.stringify({ id: 'file-id', nodes: [], edges: [] }),
    })
    const warning = workspace.bundles[0].artifacts[0].warnings[0]?.message
    expect(warning).toBeTruthy()
    render(<BundleList workspace={workspace} selectedBundle="b" onSelect={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'row-id' })
    expect(button).toHaveTextContent(/1/)
    expect(document.getElementById(button.getAttribute('aria-describedby')!)).toHaveTextContent(warning ?? '?')
  })
})

describe('BundleList onSelect', () => {
  it('makes each row the studio can show a button, and leaves the others plain', async () => {
    const onSelect = vi.fn()
    const workspace = await twoBundles()
    render(<BundleList workspace={workspace} selectedBundle="alpha" onSelect={onSelect} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'wf-1' }))
    expect(onSelect).toHaveBeenLastCalledWith(workspace.bundles[0].artifacts[0])
    await user.click(tab(/^Step templates/))
    await user.click(kindButton('subtask_template', 'step-1')!)
    expect(onSelect).toHaveBeenLastCalledWith(workspace.bundles[0].artifacts.find((a) => a.ref.id === 'step-1'))
    await user.click(tab(/^Render configs/))
    await user.click(kindButton('generic_template', 'render-1')!)
    expect(onSelect).toHaveBeenLastCalledWith(workspace.bundles[0].artifacts.find((a) => a.ref.id === 'render-1'))
    expect(kindButton('generic_template', 'form-1')).toBeNull()
    expect(kindButton('generic_template', 'broken')).toBeNull()
    expect(kindButton('zzz_custom', 'odd')).toBeNull()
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

  it('shows plain rows when no onSelect is given', async () => {
    render(<BundleList workspace={await twoBundles()} selectedBundle="alpha" />)
    expect(screen.queryByRole('button', { name: 'wf-1' })).not.toBeInTheDocument()
    expect(screen.getByText('wf-1')).toBeInTheDocument()
  })

  it('lists workflows under a sub-heading per level with counts', async () => {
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
