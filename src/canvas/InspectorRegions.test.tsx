import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { Artifact, WorkflowDefinition } from '@/domain/artifacts/types'
import { createMemoryStore } from '@/domain/memoryStore'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { Inspector } from '@/canvas/Inspector'
import type { NodeRegion } from '@/canvas/NodeDetails'

const definition: WorkflowDefinition = {
  id: 'w',
  name: 'Flow',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'fan', type: 'GATEWAY', gateway_type: 'BATCH_SPLIT', name: 'Per item' },
    { id: 'a', type: 'TASK', name: 'Alpha' },
    { id: 'b', type: 'TASK' },
    { id: 'merge', type: 'GATEWAY', gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 'fan' } },
    { id: 'choose', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' },
    { id: 'end', type: 'END' },
    { id: 'par', type: 'GATEWAY', gateway_type: 'PARALLEL_SPLIT' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'fan' },
    { id: 'e1', source_id: 'fan', target_id: 'a', condition: "kind == 'x'" },
    { id: 'e2', source_id: 'fan', target_id: 'b' },
    { id: 'e3', source_id: 'a', target_id: 'merge' },
    { id: 'e4', source_id: 'b', target_id: 'merge' },
    { id: 'e5', source_id: 'merge', target_id: 'end' },
    { id: 'ep', source_id: 'par', target_id: 'end' },
  ],
}

async function setup(selection: CanvasSelection, regionAt?: (i: number) => NodeRegion | null) {
  const store = createMemoryStore({
    'b/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'w.json' }] }),
    'b/w.json': JSON.stringify(definition),
  })
  const workspace = await openWorkspace(store)
  const artifact = findArtifact(workspace, { bundle: 'b', kind: 'workflow', id: 'w' }) as Artifact
  const graph = buildWorkflowGraph(definition)
  const onSelect = vi.fn()
  render(
    <Theme>
      <Inspector
        workspace={workspace}
        artifact={artifact}
        definition={definition}
        graph={graph}
        index={buildReferenceIndex(workspace)}
        selection={selection}
        onSelect={onSelect}
        titles={
          new Map([
            [2, 'Alpha'],
            [1, 'Per item'],
          ])
        }
        regionAt={regionAt}
      />
    </Theme>,
  )
  return { onSelect }
}

const node = (index: number, id: string): CanvasSelection => ({ element: 'node', index, id })

describe('the inspector’s header', () => {
  it('leads with the title, the id and a close button for a node', async () => {
    const { onSelect } = await setup(node(2, 'a'))
    expect(screen.getByRole('heading', { name: 'Alpha' })).toBeInTheDocument()
    expect(screen.getByText('a', { selector: 'code' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(onSelect).toHaveBeenCalledWith(null)
  })

  it('names the node by its readable id when it has no title of its own', async () => {
    await setup(node(3, 'b'))
    expect(screen.getByRole('heading', { name: 'b' })).toBeInTheDocument()
  })

  it('shows an edge by its ends with its id and a close button, and the workflow by its name with none', async () => {
    const edge = await setup({ element: 'edge', index: 1, id: 'e1' })
    expect(screen.getByRole('heading', { name: /→/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy id e1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear selection' })).toBeInTheDocument()
    expect(edge.onSelect).not.toHaveBeenCalled()
  })

  it('shows the workflow by its name, without a close button, when nothing is selected', async () => {
    await setup(null)
    expect(screen.getByRole('heading', { name: 'Flow' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear selection' })).toBeNull()
  })
})

describe('a gateway’s branches', () => {
  it('lists the out-edges of a split in order with the target’s title and the condition or Otherwise', async () => {
    const { onSelect } = await setup(node(1, 'fan'))
    const list = screen.getByRole('list', { name: 'Branches' })
    const items = within(list).getAllByRole('listitem')
    expect(items.map((i) => within(i).getByRole('button').getAttribute('aria-label'))).toEqual([
      "Branch 1: Alpha — kind == 'x'",
      'Branch 2: b — Otherwise',
    ])
    await userEvent.setup().click(within(items[1]).getByRole('button'))
    expect(onSelect).toHaveBeenCalledWith({ element: 'edge', index: 2, id: 'e2' })
  })

  it('lists the edges into a join as incoming branches', async () => {
    await setup(node(4, 'merge'))
    const list = screen.getByRole('list', { name: 'Incoming branches' })
    expect(within(list).getAllByRole('button')).toHaveLength(2)
    expect(within(list).getByRole('button', { name: 'Branch 1: Alpha — Always' })).toBeInTheDocument()
  })

  it('says Always, not Otherwise, for a branch of a parallel split that has no condition', async () => {
    await setup(node(7, 'par'))
    expect(screen.getByRole('button', { name: 'Branch 1: end — Always' })).toBeInTheDocument()
  })

  it('has no list for a gateway with no branches, or for a node that is no gateway', async () => {
    await setup(node(5, 'choose'))
    expect(screen.queryByRole('list', { name: /branches/i })).toBeNull()
  })
})

describe('a split’s region section', () => {
  const region = (collapsed: boolean, onToggle = vi.fn()): NodeRegion => ({
    name: 'Per item',
    tasks: 2,
    gateways: 2,
    collapsed,
    onToggle,
  })

  it('shows the counts and a Collapse region button that toggles', async () => {
    const onToggle = vi.fn()
    await setup(node(1, 'fan'), (i) => (i === 1 ? region(false, onToggle) : null))
    expect(screen.getByText('2 tasks · 2 gateways')).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Collapse region' }))
    expect(onToggle).toHaveBeenCalledOnce()
  })

  it('offers Expand region for a collapsed region', async () => {
    await setup(node(1, 'fan'), () => region(true))
    expect(screen.getByRole('button', { name: 'Expand region' })).toBeInTheDocument()
  })

  it('has no region section for a node that starts no region', async () => {
    await setup(node(2, 'a'), () => null)
    expect(screen.queryByRole('button', { name: /region/ })).toBeNull()
  })
})

describe('a block’s section', () => {
  const block = (collapsed: boolean, onToggle = vi.fn()): NodeRegion => ({
    name: 'Alpha',
    tasks: 2,
    gateways: 1,
    collapsed,
    onToggle,
    kind: 'block',
    decision: 'by kind: x | otherwise',
    inside: Array.from({ length: 10 }, (_, i) => `Step ${i}`),
    starts: true,
  })

  it('names the block, says what it decides and offers Collapse block', async () => {
    const onToggle = vi.fn()
    await setup(node(2, 'a'), () => block(false, onToggle))
    const section = screen.getByRole('heading', { name: 'Block' }).parentElement!
    expect(within(section).getByText('Alpha')).toBeInTheDocument()
    expect(within(section).getByText('by kind: x | otherwise')).toBeInTheDocument()
    expect(within(section).queryByText(/^Inside:/)).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Collapse block' }))
    expect(onToggle).toHaveBeenCalledOnce()
  })

  it('lists what a collapsed block holds, up to eight titles, and offers Expand block', async () => {
    await setup(node(2, 'a'), () => block(true))
    expect(
      screen.getByText('Inside: Step 0, Step 1, Step 2, Step 3, Step 4, Step 5, Step 6, Step 7 and 2 more'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Expand block' })).toBeInTheDocument()
  })
})
