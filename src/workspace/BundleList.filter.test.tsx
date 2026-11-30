import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, type Workspace } from '@/domain/workspace'
import { BundleList, type RevealRequest } from '@/workspace/BundleList'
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

function Harness({ ws, reveal }: { ws: Workspace; reveal?: RevealRequest }) {
  const [state, setState] = useState<WorkspaceListState>({ query: '', taskGroupsOpen: new Set() })
  return (
    <Theme>
      <input aria-label="query" value={state.query} onChange={(e) => setState({ ...state, query: e.target.value })} />
      <BundleList
        workspace={ws}
        selectedBundle="b"
        onSelect={vi.fn()}
        listState={state}
        onListStateChange={setState}
        reveal={reveal}
      />
    </Theme>
  )
}

/** The row button of the workflow with this id; null when it isn't rendered. */
const rowButton = (id: string): HTMLElement | null =>
  screen.queryAllByRole('button').find((b) => b.dataset.artifactId === id) ?? null

describe('BundleList macro folders', () => {
  it('groups macro workflows by folder, and keeps task workflows behind a button', async () => {
    render(<Harness ws={await workspace()} />)
    expect(screen.getAllByRole('group', { name: /^Folder / }).map((g) => g.getAttribute('aria-label'))).toEqual([
      'Folder alpha',
      'Folder beta',
    ])
    const tasks = screen.getByRole('button', { name: 'Show task workflows' })
    expect(tasks).toHaveTextContent('Show task workflows')
    expect(tasks).toHaveAttribute('aria-expanded', 'false')
    expect(rowButton('t1')).toBeNull()
    await userEvent.setup().click(tasks)
    expect(tasks).toHaveAttribute('aria-expanded', 'true')
    expect(rowButton('t1')).toBeVisible()
  })

  it('filters by id, name and folder, opens the task group and says when nothing matches', async () => {
    render(<Harness ws={await workspace()} />)
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('query'), 'beta')
    expect(screen.getByRole('button', { name: 'Show task workflows' })).toBeDisabled()
    expect(rowButton('m3')).toBeVisible()
    expect(rowButton('m1')).toBeNull()
    expect(rowButton('t1')).toBeVisible()
    await user.clear(screen.getByLabelText('query'))
    await user.type(screen.getByLabelText('query'), 'no such thing')
    expect(screen.getAllByText('No workflow matches “no such thing”.')).toHaveLength(2)
  })

  it('opens another bundle that has a match, and keeps it open after the filter is cleared', async () => {
    render(<Harness ws={await workspace()} />)
    const user = userEvent.setup()
    const other = screen.getByText('c').closest('details') as HTMLDetailsElement
    expect(other.open).toBe(false)
    await user.type(screen.getByLabelText('query'), 'other')
    expect(other.open).toBe(true)
    await user.clear(screen.getByLabelText('query'))
    expect(other.open).toBe(true)
    fireEvent.click(within(other).getByText('c'))
  })

  it('opens the bundle that holds a revealed artifact', async () => {
    const ws = await workspace()
    const { rerender } = render(<Harness ws={ws} />)
    const other = screen.getByText('c').closest('details') as HTMLDetailsElement
    expect(other.open).toBe(false)
    rerender(<Harness ws={ws} reveal={{ path: 'c/other.json', seq: 1 }} />)
    expect(other.open).toBe(true)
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
