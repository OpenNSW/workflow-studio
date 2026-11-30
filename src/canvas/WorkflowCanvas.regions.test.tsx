import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { findRegions } from '@/domain/workflowRegions'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import type { CanvasSelection } from '@/canvas/graph/selection'
import type { CanvasEditHandlers } from '@/canvas/WorkflowCanvas'
import { WorkflowCanvas } from '@/canvas/WorkflowCanvas'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'fan', type: 'GATEWAY', gateway_type: 'BATCH_SPLIT', name: 'Per item' },
    { id: 'work', type: 'TASK', name: 'Do the work', task_template_id: 'tt' },
    { id: 'merge', type: 'GATEWAY', gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 'fan' } },
    { id: 'other', type: 'TASK', name: 'Something else' },
    { id: 'end', type: 'END' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'fan' },
    { id: 'e1', source_id: 'fan', target_id: 'work' },
    { id: 'e2', source_id: 'work', target_id: 'merge' },
    { id: 'e3', source_id: 'merge', target_id: 'end' },
    { id: 'e4', source_id: 'start', target_id: 'other' },
    { id: 'e5', source_id: 'other', target_id: 'end' },
  ],
}
const graph = buildWorkflowGraph(definition)
const regions = findRegions(definition)
const labels = new Map([[1, { name: 'Per item', tasks: 1, gateways: 2 }]])
const titles = new Map(graph.nodes.map((n) => [n.index, typeof n.node.name === 'string' ? n.node.name : n.label]))

const collapsedLayout = layoutWorkflow(graph, new Map(), { regions, collapsed: new Set([1]) })
const plainLayout = layoutWorkflow(graph)

function handlers() {
  const onEditKey = vi.fn()
  const edit: CanvasEditHandlers = {
    onDrag: vi.fn(),
    onDragEnd: vi.fn(),
    onConnect: vi.fn(),
    onEditKey,
    onPaletteDrop: vi.fn(),
  }
  return { edit, onEditKey }
}

interface Spies {
  onExpandRegion?: (s: number) => void
  onCollapseAll?: () => void
  onExpandAll?: () => void
  onReveal?: (i: number) => void
  edit?: CanvasEditHandlers
  initial?: CanvasSelection
}

function Harness({ collapsed = true, ...spies }: Spies & { collapsed?: boolean }) {
  const [selection, setSelection] = useState<CanvasSelection>(spies.initial ?? null)
  return (
    <Theme>
      <div style={{ width: 800, height: 600 }}>
        <WorkflowCanvas
          graph={graph}
          layout={collapsed ? collapsedLayout : plainLayout}
          selection={selection}
          onSelect={setSelection}
          titles={titles}
          regions={labels}
          geometryHint="Expand all regions to move or add nodes"
          {...spies}
        />
      </div>
    </Theme>
  )
}

async function canvas() {
  const region = await screen.findByRole('region', { name: 'Workflow canvas' })
  await waitFor(() => expect(region.querySelector('[data-x]')).not.toBeNull())
  return region
}

const box = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-region="fan"]')

describe('WorkflowCanvas with a collapsed region', () => {
  it('draws the region as one box, with its name and counts, and none of its members', async () => {
    render(<Harness />)
    const c = await canvas()
    expect(box(c)).toHaveAttribute('aria-label', 'region Per item')
    expect(box(c)).toHaveTextContent('1 task · 2 gateways')
    expect(box(c)).not.toHaveAttribute('data-x')
    expect(c.querySelector('[aria-label="TASK work"]')).toBeNull()
    expect(c.querySelector('[aria-label="GATEWAY merge"]')).toBeNull()
    expect(c.querySelector('[aria-label="TASK other"]')).not.toBeNull()
    expect(c.querySelector('[aria-label="edge e0"]')).toHaveAttribute('data-target', 'fan')
    expect(c.querySelector('[aria-label="edge e1"]')).toBeNull()
  })

  it('expands the region on Enter and on a double-click, and selects its split on a click', async () => {
    const onExpandRegion = vi.fn()
    const user = userEvent.setup()
    render(<Harness onExpandRegion={onExpandRegion} />)
    const c = await canvas()
    box(c)?.focus()
    await user.keyboard('{Enter}')
    expect(onExpandRegion).toHaveBeenCalledWith(1)
    onExpandRegion.mockClear()
    await user.dblClick(box(c) as HTMLElement)
    expect(onExpandRegion).toHaveBeenCalledWith(1)
    await user.click(box(c) as HTMLElement)
    expect(box(c)).toHaveClass('selected')
  })

  it('takes no edit key on the box', async () => {
    const { edit, onEditKey } = handlers()
    const user = userEvent.setup()
    render(<Harness edit={edit} />)
    const c = await canvas()
    box(c)?.focus()
    await user.keyboard('{Delete}{Backspace}{Alt>}{ArrowRight}{/Alt}')
    expect(onEditKey).not.toHaveBeenCalled()
  })

  it('refuses a move while collapsed, says why, and still passes a delete', async () => {
    const { edit, onEditKey } = handlers()
    const user = userEvent.setup()
    render(<Harness edit={edit} />)
    const c = await canvas()
    const other = c.querySelector<HTMLElement>('[aria-label="TASK other"]') as HTMLElement
    other.focus()
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}')
    expect(onEditKey).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByText('Expand all regions to move or add nodes')).toBeInTheDocument())
    await user.keyboard('{Delete}')
    expect(onEditKey).toHaveBeenCalledWith({ kind: 'delete' }, { element: 'node', index: 4, id: 'other' })
  })

  it('moves a node with Alt+arrow when nothing is collapsed', async () => {
    const { edit, onEditKey } = handlers()
    const user = userEvent.setup()
    render(<Harness collapsed={false} edit={edit} />)
    const c = await canvas()
    c.querySelector<HTMLElement>('[aria-label="TASK other"]')?.focus()
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}')
    expect(onEditKey).toHaveBeenCalledWith({ kind: 'move', dx: 10, dy: 0 }, expect.objectContaining({ id: 'other' }))
  })

  it('offers Collapse all regions when something is open, and Expand all when something is collapsed', async () => {
    const onCollapseAll = vi.fn()
    const onExpandAll = vi.fn()
    const user = userEvent.setup()
    const open = render(<Harness collapsed={false} onCollapseAll={onCollapseAll} onExpandAll={onExpandAll} />)
    await canvas()
    const tools = screen.getByRole('toolbar', { name: 'Canvas tools' })
    expect(within(tools).queryByRole('button', { name: 'Expand all collapsed regions' })).toBeNull()
    await user.click(within(tools).getByRole('button', { name: 'Collapse all regions' }))
    expect(onCollapseAll).toHaveBeenCalledOnce()
    open.unmount()

    render(<Harness onCollapseAll={onCollapseAll} onExpandAll={onExpandAll} />)
    await canvas()
    const closed = screen.getByRole('toolbar', { name: 'Canvas tools' })
    expect(within(closed).queryByRole('button', { name: 'Collapse all regions' })).toBeNull()
    await user.click(within(closed).getByRole('button', { name: 'Expand all collapsed regions' }))
    expect(onExpandAll).toHaveBeenCalledOnce()
  })
})

describe('the canvas’s place in the tab order', () => {
  it('keeps one element in the tab order when the focused edge is hidden by a collapse', async () => {
    const { rerender } = render(<Harness collapsed={false} />)
    const c = await canvas()
    c.querySelector<HTMLElement>('[aria-label="edge e1"]')?.focus()
    rerender(<Harness collapsed />)
    await waitFor(() => expect(c.querySelector('[aria-label="edge e1"]')).toBeNull())
    expect(c.querySelectorAll('[data-id][tabindex="0"]')).toHaveLength(1)
  })

  it('moves the tab stop to the region box when the focused node is inside the region that collapses', async () => {
    const { rerender } = render(<Harness collapsed={false} />)
    const c = await canvas()
    c.querySelector<HTMLElement>('[aria-label="TASK work"]')?.focus()
    rerender(<Harness collapsed />)
    await waitFor(() => expect(box(c)).not.toBeNull())
    expect(box(c)).toHaveAttribute('tabindex', '0')
  })
})

describe('WorkflowCanvas Find node', () => {
  it('opens on "/" and picks a node hidden in a collapsed region, asking for it to be revealed', async () => {
    const onReveal = vi.fn()
    const user = userEvent.setup()
    render(<Harness onReveal={onReveal} />)
    await canvas()
    await user.keyboard('/')
    await user.type(screen.getByRole('combobox', { name: 'Find node' }), 'do the work')
    await user.click(screen.getByRole('option'))
    expect(onReveal).toHaveBeenCalledWith(2)
    expect(screen.queryByRole('combobox', { name: 'Find node' })).toBeNull()
  })

  it('opens from its button and with Ctrl+F in the canvas, and closes on Escape', async () => {
    const user = userEvent.setup()
    render(<Harness collapsed={false} />)
    const c = await canvas()
    await user.click(screen.getByRole('button', { name: 'Find node' }))
    expect(screen.getByRole('combobox', { name: 'Find node' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('combobox', { name: 'Find node' })).toBeNull()
    c.querySelector<HTMLElement>('[aria-label="TASK other"]')?.focus()
    await user.keyboard('{Control>}f{/Control}')
    expect(screen.getByRole('combobox', { name: 'Find node' })).toBeInTheDocument()
  })

  it('does not open for "/" typed in a text field or a dialog', async () => {
    const user = userEvent.setup()
    render(
      <>
        <input aria-label="elsewhere" />
        <div role="dialog" aria-label="a dialog">
          <button>inside</button>
        </div>
        <Harness collapsed={false} />
      </>,
    )
    await canvas()
    await user.click(screen.getByLabelText('elsewhere'))
    await user.keyboard('/')
    screen.getByRole('button', { name: 'inside' }).focus()
    await user.keyboard('/')
    expect(screen.queryByRole('combobox', { name: 'Find node' })).toBeNull()
  })
})

describe('WorkflowCanvas path marks and view', () => {
  it('marks nothing without a selection, and the paths through the selected node with one', async () => {
    const { rerender } = render(<Harness collapsed={false} />)
    const c = await canvas()
    expect(c.querySelectorAll('[data-path]')).toHaveLength(0)
    rerender(<Harness collapsed={false} initial={{ element: 'node', index: 2, id: 'work' }} />)
    const mark = (label: string) => c.querySelector(`[aria-label="${label}"]`)?.getAttribute('data-path')
    expect(mark('TASK work')).toBeNull()
    fireEvent.click(c.querySelector('[aria-label="TASK work"]') as HTMLElement)
    await waitFor(() => expect(mark('TASK work')).toBe('on'))
    expect(mark('TASK other')).toBe('off')
    expect(mark('edge e1')).toBe('on')
    expect(mark('edge e4')).toBe('off')
  })

  it('reports its viewport and offers zoom, fit and the whole workflow', async () => {
    const user = userEvent.setup()
    render(<Harness collapsed={false} />)
    const c = await canvas()
    expect(c.getAttribute('data-viewport')).toMatch(/^-?[\d.]+ -?[\d.]+ [\d.]+$/)
    for (const name of ['zoom in', 'zoom out', 'fit view', 'Show whole workflow']) {
      await user.click(within(c).getByRole('button', { name }))
    }
  })
})
