import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, type Workspace } from '@/domain/workspace'
import { BundleList, type RevealRequest } from '@/workspace/BundleList'
import { textOf } from '@/test/acceptance/canvasApp'
import {
  macroFolders,
  filterWorkflows,
  processFolder,
  type WorkflowRow,
  type WorkspaceListState,
} from '@/workspace/workflowGroups'

/** Two macro workflows in one folder and one in another, one task workflow, and a bundle of its own. */
const rows = [
  { id: 'm1', path: 'alpha/m1/workflow.json', macro: true },
  { id: 'm2', path: 'alpha/m2/workflow.json', macro: true },
  { id: 'm3', path: 'beta/m3/workflow.json', macro: true },
  { id: 't1', path: 'beta/t1/workflow.json', macro: false },
]

async function workspace(): Promise<Workspace> {
  const files: Record<string, string> = {
    'b/manifest.json': JSON.stringify({
      artifacts: [
        ...rows.map((r) => ({ id: r.id, kind: 'workflow', version: '', path: r.path })),
        { id: 'tt', kind: 'task_template', version: '', path: 'tt.json' },
      ],
    }),
    'b/tt.json': JSON.stringify({ id: 'tt', workflow_id: 't1' }),
    'c/manifest.json': JSON.stringify({
      artifacts: [{ id: 'other', kind: 'workflow', version: '', path: 'other.json' }],
    }),
    'c/other.json': JSON.stringify({ id: 'other', nodes: [], edges: [] }),
  }
  for (const r of rows) {
    files[`b/${r.path}`] = JSON.stringify({
      id: r.id,
      name: r.macro ? `Macro ${r.id}` : `Task ${r.id}`,
      nodes: r.macro ? [{ id: 'run', type: 'TASK', task_template_id: 'tt' }] : [],
      edges: [],
    })
  }
  return openWorkspace(createMemoryStore(files))
}

function Harness({
  ws,
  reveal,
  onState,
}: {
  ws: Workspace
  reveal?: RevealRequest
  onState?: (s: WorkspaceListState) => void
}) {
  const [state, setState] = useState<WorkspaceListState>({ query: '', taskGroupsOpen: new Set() })
  return (
    <Theme>
      <input aria-label="query" value={state.query} onChange={(e) => setState({ ...state, query: e.target.value })} />
      <BundleList
        workspace={ws}
        selectedBundle="b"
        onSelect={vi.fn()}
        listState={state}
        onListStateChange={(next) => {
          setState(next)
          onState?.(next)
        }}
        reveal={reveal}
      />
    </Theme>
  )
}

/** The row button of the artifact with this id; null when it isn't shown. */
const rowButton = (id: string): HTMLElement | null =>
  screen.queryAllByRole('button').find((b) => b.dataset.artifactId === id) ?? null

const railButton = (name: string): HTMLElement => document.querySelector<HTMLElement>(`[data-bundle="${name}"]`)!

describe('BundleList macro folders', () => {
  it('groups macro workflows by folder, and keeps task workflows behind a button', async () => {
    render(<Harness ws={await workspace()} />)
    expect(screen.getAllByRole('group', { name: /^Folder / }).map((g) => g.getAttribute('aria-label'))).toEqual([
      'Folder alpha',
      'Folder beta',
    ])
    const tasks = screen.getByRole('button', { name: 'Show task workflows' })
    expect(tasks).toHaveAttribute('aria-expanded', 'false')
    expect(rowButton('t1')).toBeNull()
    await userEvent.setup().click(tasks)
    expect(tasks).toHaveAttribute('aria-expanded', 'true')
    expect(rowButton('t1')).toBeVisible()
  })

  it('keeps macro workflows flat when every folder holds one', async () => {
    const files: Record<string, string> = {
      'b/manifest.json': JSON.stringify({
        artifacts: [
          { id: 'm1', kind: 'workflow', version: '', path: 'one/w.json' },
          { id: 'm2', kind: 'workflow', version: '', path: 'two/w.json' },
        ],
      }),
      'b/one/w.json': JSON.stringify({ id: 'm1', nodes: [], edges: [] }),
      'b/two/w.json': JSON.stringify({ id: 'm2', nodes: [], edges: [] }),
    }
    render(<Harness ws={await openWorkspace(createMemoryStore(files))} />)
    expect(screen.queryAllByRole('group', { name: /^Folder / })).toEqual([])
    expect(rowButton('m1')).toBeVisible()
    expect(rowButton('m2')).toBeVisible()
  })
})

describe('BundleList search', () => {
  it('lists hits across bundles and kinds under "bundle · kind" headings, with level tags on workflows', async () => {
    render(<Harness ws={await workspace()} />)
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('query'), 't')
    const results = screen.getByRole('region', { name: 'Search results' })
    const headings = within(results)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent)
    expect(headings).toEqual(['b · Workflows 2', 'b · Task templates 1', 'c · Workflows 1'])
    expect(textOf(rowButton('t1')!)).toMatch(/\bTask\b/)
    expect(textOf(rowButton('m3')!)).toMatch(/\bMacro\b/)
    expect(rowButton('tt')).toBeVisible()
    expect(screen.queryByRole('tablist')).toBeNull()
  })

  it('matches every word in the id, title or folder, counts hits in the rail and says when nothing matches', async () => {
    render(<Harness ws={await workspace()} />)
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('query'), 'beta')
    expect(rowButton('m3')).toBeVisible()
    expect(rowButton('t1')).toBeVisible()
    expect(rowButton('m1')).toBeNull()
    expect(railButton('b')).toHaveTextContent(/2$/)
    expect(railButton('c')).toHaveTextContent(/0$/)
    await user.clear(screen.getByLabelText('query'))
    await user.type(screen.getByLabelText('query'), 'macro m2')
    expect(rowButton('m2')).toBeVisible()
    expect(rowButton('m1')).toBeNull()
    await user.clear(screen.getByLabelText('query'))
    await user.type(screen.getByLabelText('query'), 'no such thing')
    expect(screen.getByText('Nothing matches “no such thing”.')).toBeInTheDocument()
  })

  it('shows the first rows of a long group and the rest on request', async () => {
    const rowsOf = Array.from({ length: 30 }, (_, i) => ({
      id: `s${i}`,
      kind: 'subtask_template',
      version: '',
      path: `s${i}.json`,
    }))
    const files: Record<string, string> = { 'b/manifest.json': JSON.stringify({ artifacts: rowsOf }) }
    for (const r of rowsOf) files[`b/${r.path}`] = JSON.stringify({ id: r.id })
    render(<Harness ws={await openWorkspace(createMemoryStore(files))} />)
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('query'), 's')
    expect(screen.getAllByRole('button').filter((b) => b.dataset.artifactKind === 'subtask_template')).toHaveLength(25)
    await user.click(screen.getByRole('button', { name: 'Show all 30' }))
    expect(screen.getAllByRole('button').filter((b) => b.dataset.artifactKind === 'subtask_template')).toHaveLength(30)
  })
})

describe('BundleList list state', () => {
  it('keeps the chosen bundle and kind tab in the list state, and shows them from it', async () => {
    const ws = await workspace()
    const states: WorkspaceListState[] = []
    const { unmount } = render(<Harness ws={ws} onState={(s) => states.push(s)} />)
    const user = userEvent.setup()
    await user.click(railButton('c'))
    expect(states.at(-1)?.bundle).toBe('c')
    await user.click(railButton('b'))
    await user.click(screen.getByRole('tab', { name: /^Task templates/ }))
    expect(states.at(-1)).toMatchObject({ bundle: 'b', kind: 'task_template' })
    unmount()
    render(
      <Theme>
        <BundleList workspace={ws} selectedBundle="c" listState={states.at(-1)} onListStateChange={vi.fn()} />
      </Theme>,
    )
    expect(railButton('b')).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('tab', { name: /^Task templates/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('falls back to the first tab when the kept kind isn’t in the bundle', async () => {
    render(
      <Theme>
        <BundleList
          workspace={await workspace()}
          listState={{ query: '', taskGroupsOpen: new Set(), bundle: 'c', kind: 'task_template' }}
        />
      </Theme>,
    )
    expect(screen.getByRole('tab', { name: /^Workflows/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('reveals an artifact: shows its bundle and tab, clears the search and highlights its row', async () => {
    const ws = await workspace()
    const states: WorkspaceListState[] = []
    const { rerender } = render(<Harness ws={ws} onState={(s) => states.push(s)} />)
    await userEvent.setup().type(screen.getByLabelText('query'), 'zzz')
    rerender(<Harness ws={ws} reveal={{ path: 'b/tt.json', seq: 1 }} onState={(s) => states.push(s)} />)
    expect(states.at(-1)).toMatchObject({ query: '', bundle: 'b', kind: 'task_template' })
    expect(screen.getByRole('tab', { name: /^Task templates/ })).toHaveAttribute('aria-selected', 'true')
    expect(document.querySelector('[data-artifact-path="b/tt.json"]')!.className).toContain('accent')
    rerender(<Harness ws={ws} reveal={{ path: 'c/other.json', seq: 2 }} onState={(s) => states.push(s)} />)
    expect(railButton('c')).toHaveAttribute('aria-current', 'true')
  })
})

describe('workflowGroups helpers', () => {
  const row = (rowPath: string, name = ''): WorkflowRow => ({
    artifact: {
      ref: { bundle: 'b', kind: 'workflow', id: rowPath.replace(/\W/g, '_'), version: '' },
      path: `b/${rowPath}`,
      rowPath,
      model: { kind: 'workflow', value: { id: 'x', ...(name === '' ? {} : { name }), nodes: [], edges: [] } },
      loadError: null,
      warnings: [],
      problems: [],
      source: null,
    },
    runBy: [],
    reason: null,
  })

  it('processFolder is empty for a file at the root of the bundle', () => {
    expect(processFolder(row('loose.json').artifact)).toBe('')
    expect(processFolder(row('a/b/c.json').artifact)).toBe('a')
  })

  it('macroFolders puts the biggest folder first, then in the order folders appear, and names the root', () => {
    const list = [row('x/1.json'), row('y/1.json'), row('y/2.json'), row('z/1.json'), row('top.json')]
    expect(macroFolders(list).map((f) => [f.folder, f.rows.length])).toEqual([
      ['y', 2],
      ['x', 1],
      ['z', 1],
      ['', 1],
    ])
  })

  it('filterWorkflows matches the name too, every word, and keeps everything for a blank query', () => {
    const list = [row('a/1.json', 'Export Permit'), row('a/2.json', 'Import Permit')]
    expect(filterWorkflows(list, 'permit export')).toEqual([list[0]])
    expect(filterWorkflows(list, ' ')).toEqual(list)
    expect(filterWorkflows([{ ...list[0], artifact: { ...list[0].artifact, model: null } }], 'export')).toEqual([])
  })
})
