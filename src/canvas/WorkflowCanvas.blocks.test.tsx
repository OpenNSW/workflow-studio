import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import type { CanvasSelection } from '@/canvas/graph/selection'
import type { RegionLabel } from '@/canvas/canvasModel'
import { FOCUS_DIMMED_OPACITY } from '@/canvas/canvasModel'
import { NODE_KIND_STYLE } from '@/canvas/nodeStyle'
import { REGION_SCALE, REGION_TONE } from '@/canvas/regionStyle'
import { WorkflowCanvas } from '@/canvas/WorkflowCanvas'

/** start → a → b → c → d → e → end, with b…d a block entered at b. */
const definition: WorkflowDefinition = {
  id: 'w',
  nodes: ['start', 'a', 'b', 'c', 'd', 'e', 'end'].map((id, i) => ({
    id,
    type: i === 0 ? 'START' : i === 6 ? 'END' : 'TASK',
  })),
  edges: ['start', 'a', 'b', 'c', 'd', 'e'].map((id, i, all) => ({
    id: `e${i}`,
    source_id: id,
    target_id: i + 1 < all.length ? all[i + 1] : 'end',
  })),
}
const graph = buildWorkflowGraph(definition)
const blockLayout = layoutWorkflow(graph, new Map(), {
  regions: [{ split: 2, members: [2, 3, 4], parent: null }],
  collapsed: new Set([2]),
})
const plainLayout = layoutWorkflow(graph)
const labels = new Map<number, RegionLabel>([
  [2, { name: 'B', tasks: 3, gateways: 0, kind: 'block', more: 2, decision: 'by x: 1 | 2' }],
])

function Harness(props: {
  collapsed?: boolean
  onExpandRegion?: (entry: number) => void
  onOverview?: () => void
  initial?: CanvasSelection
}) {
  const [selection, setSelection] = useState<CanvasSelection>(props.initial ?? null)
  return (
    <Theme>
      <div style={{ width: 800, height: 600 }}>
        <WorkflowCanvas
          graph={graph}
          layout={props.collapsed ? blockLayout : plainLayout}
          selection={selection}
          onSelect={setSelection}
          regions={labels}
          onExpandRegion={props.onExpandRegion}
          onOverview={props.onOverview}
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

const tools = () => screen.getByRole('toolbar', { name: 'Canvas tools' })

describe('a collapsed block’s box', () => {
  it('says it is a block, its name, how many more it holds and its counts, with what it decides as a tooltip', async () => {
    render(<Harness collapsed />)
    const c = await canvas()
    const box = c.querySelector<HTMLElement>('[data-region="b"]')!
    expect(box).toHaveAttribute('aria-label', 'block B')
    expect(box).toHaveAttribute('data-block', 'block')
    expect(box).toHaveTextContent('Block')
    expect(box).toHaveTextContent('+2 more')
    expect(box).toHaveTextContent('3 tasks · 0 gateways')
    expect(box.querySelector('[title]')).toHaveAttribute('title', 'B\nby x: 1 | 2')
  })

  it('opens from its expand control, and a click elsewhere on it selects it', async () => {
    const onExpandRegion = vi.fn()
    const user = userEvent.setup()
    render(<Harness collapsed onExpandRegion={onExpandRegion} />)
    const c = await canvas()
    const box = c.querySelector<HTMLElement>('[data-region="b"]')!
    await user.click(box.querySelector('[data-expand]')!)
    expect(onExpandRegion).toHaveBeenCalledWith(2)
    await user.click(within(box).getByText('B'))
    expect(onExpandRegion).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(c.querySelector('[data-region="b"]')).toHaveClass('selected'))
  })

  it('is drawn in the region colour, never the gateway or warning amber', async () => {
    expect(REGION_SCALE).not.toBe(NODE_KIND_STYLE.GATEWAY.color)
    for (const value of Object.values(REGION_TONE)) {
      expect(value).not.toMatch(/amber/)
      expect(value).toMatch(new RegExp(`--${REGION_SCALE}-|--color-panel`))
    }
    render(<Harness collapsed />)
    const c = await canvas()
    const box = c.querySelector<HTMLElement>('[data-region="b"] [data-tone="region"]')!
    expect(box.outerHTML).not.toMatch(/amber/)
    expect(box.className).toContain(REGION_TONE.border)
    expect(box.style.background).toContain(`--${REGION_SCALE}-a3`)
  })
})

describe('a selected node inside a collapsed block', () => {
  it('is drawn as the box, selected', async () => {
    render(<Harness collapsed initial={{ element: 'node', index: 3, id: 'c' }} />)
    const c = await canvas()
    const box = c.querySelector<HTMLElement>('[data-region="b"]')!
    await waitFor(() => expect(box).toHaveClass('selected'))
    expect(c.querySelector('[aria-label="TASK c"]')).toBeNull()
  })
})

describe('the overview action', () => {
  it('offers "Collapse to overview" only when given one, and calls it', async () => {
    const onOverview = vi.fn()
    const user = userEvent.setup()
    const { unmount } = render(<Harness />)
    await canvas()
    expect(within(tools()).queryByRole('button', { name: 'Collapse to overview' })).toBeNull()
    unmount()
    render(<Harness onOverview={onOverview} />)
    await canvas()
    await user.click(within(tools()).getByRole('button', { name: 'Collapse to overview' }))
    expect(onOverview).toHaveBeenCalledOnce()
  })
})

describe('focus mode', () => {
  const mark = (c: HTMLElement, label: string) => c.querySelector(`[aria-label="${label}"]`)?.getAttribute('data-path')

  it('keeps two steps around the selection bright and fades the rest further; the button shows it is on', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const c = await canvas()
    fireEvent.click(c.querySelector('[aria-label="TASK c"]') as HTMLElement)
    await waitFor(() => expect(mark(c, 'TASK c')).toBe('on'))
    // Without focus mode the whole path is bright.
    expect(mark(c, 'START start')).toBe('on')
    const toggle = within(tools()).getByRole('button', { name: 'Focus' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(mark(c, 'START start')).toBe('off'))
    for (const on of ['TASK a', 'TASK b', 'TASK d', 'TASK e', 'edge e1', 'edge e4']) expect(mark(c, on), on).toBe('on')
    for (const off of ['END end', 'edge e0', 'edge e5']) expect(mark(c, off), off).toBe('off')
    const start = c.querySelector<HTMLElement>('.react-flow__node[data-id="n0"]')!
    expect(Number(start.style.opacity)).toBe(FOCUS_DIMMED_OPACITY)
  })

  it('turns on with F, focusing on the focused node when nothing is selected, and Escape clears it', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const c = await canvas()
    c.querySelector<HTMLElement>('[aria-label="TASK a"]')!.focus()
    await user.keyboard('f')
    expect(within(tools()).getByRole('button', { name: 'Focus' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(mark(c, 'TASK a')).toBe('on'))
    expect(mark(c, 'TASK d')).toBe('off')
    await user.keyboard('{Escape}')
    expect(within(tools()).getByRole('button', { name: 'Focus' })).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(c.querySelectorAll('[data-path]')).toHaveLength(0))
  })

  it('keeps a box bright when a member is within two steps', async () => {
    const user = userEvent.setup()
    render(<Harness collapsed initial={{ element: 'node', index: 6, id: 'end' }} />)
    const c = await canvas()
    await user.click(within(tools()).getByRole('button', { name: 'Focus' }))
    await waitFor(() => expect(mark(c, 'END end')).toBe('on'))
    // d, two steps up from end, is inside the box.
    expect(c.querySelector('[data-region="b"]')).toHaveAttribute('data-path', 'on')
    expect(mark(c, 'TASK a')).toBe('off')
  })
})
