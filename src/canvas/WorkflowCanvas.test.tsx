import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import type { CanvasSelection, Chosen } from '@/canvas/graph/selection'
import { WorkflowCanvas } from '@/canvas/WorkflowCanvas'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'work', type: 'TASK', task_template_id: 'tt' },
    { id: 'end', type: 'END' },
  ],
  edges: [
    { id: 'e1', source_id: 'start', target_id: 'work' },
    { id: 'e2', source_id: 'work', target_id: 'end' },
  ],
}
const graph = buildWorkflowGraph(definition)
const layout = layoutWorkflow(graph)

function Harness({
  onActivate,
  onSelectSpy,
  initial = null,
  autoFocus,
}: {
  onActivate?: (s: Chosen) => string | null
  onSelectSpy?: (s: CanvasSelection) => void
  initial?: CanvasSelection
  autoFocus?: boolean
}) {
  const [selection, setSelection] = useState<CanvasSelection>(initial)
  return (
    <Theme>
      <div style={{ width: 800, height: 600 }}>
        <WorkflowCanvas
          graph={graph}
          layout={layout}
          selection={selection}
          onSelect={(s) => {
            onSelectSpy?.(s)
            setSelection(s)
          }}
          onActivate={onActivate}
          autoFocus={autoFocus}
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

const work = () => screen.getByLabelText('TASK work', { selector: '[data-x]' })

describe('WorkflowCanvas keys', () => {
  it('Space selects the focused element', async () => {
    const onSelectSpy = vi.fn()
    const user = userEvent.setup()
    render(<Harness onSelectSpy={onSelectSpy} />)
    await canvas()
    work().focus()
    await user.keyboard(' ')
    expect(onSelectSpy).toHaveBeenLastCalledWith({ element: 'node', index: 1, id: 'work' })
  })

  it('Enter on an unselected element selects it and does not activate it', async () => {
    const onActivate = vi.fn()
    const onSelectSpy = vi.fn()
    const user = userEvent.setup()
    render(<Harness onActivate={onActivate} onSelectSpy={onSelectSpy} />)
    await canvas()
    work().focus()
    await user.keyboard('{Enter}')
    expect(onSelectSpy).toHaveBeenLastCalledWith({ element: 'node', index: 1, id: 'work' })
    expect(onActivate).not.toHaveBeenCalled()
  })

  it('says why activation opened nothing, until a click on another element', async () => {
    const onActivate = vi.fn(() => 'Gateways don’t open')
    const user = userEvent.setup()
    render(<Harness onActivate={onActivate} initial={{ element: 'node', index: 1, id: 'work' }} />)
    await canvas()
    work().focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('status')).toHaveTextContent('Gateways don’t open')
    await user.click(screen.getByLabelText('END end', { selector: '[data-x]' }))
    expect(screen.getByRole('status')).toHaveTextContent('')
  })

  it('Enter on the selected element activates it and does not select again', async () => {
    const onActivate = vi.fn()
    const onSelectSpy = vi.fn()
    const user = userEvent.setup()
    render(
      <Harness onActivate={onActivate} onSelectSpy={onSelectSpy} initial={{ element: 'node', index: 1, id: 'work' }} />,
    )
    await canvas()
    work().focus()
    await user.keyboard('{Enter}')
    expect(onActivate).toHaveBeenCalledWith({ element: 'node', index: 1, id: 'work' })
    expect(onSelectSpy).not.toHaveBeenCalled()
  })

  it('Enter on a different element than the selected one selects it', async () => {
    const onActivate = vi.fn()
    const user = userEvent.setup()
    render(<Harness onActivate={onActivate} initial={{ element: 'node', index: 0, id: 'start' }} />)
    await canvas()
    work().focus()
    await user.keyboard('{Enter}')
    expect(onActivate).not.toHaveBeenCalled()
  })

  it('→ follows the out-edge, Shift+→ focuses it, and Alt+arrow leaves focus where it is', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await canvas()
    work().focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(screen.getByLabelText('END end', { selector: '[data-x]' }))
    work().focus()
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}')
    expect(document.activeElement).toBe(work())
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}')
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^edge /)
  })

  it('Home and End move to the first and last node, and Escape clears the selection', async () => {
    const onSelectSpy = vi.fn()
    const user = userEvent.setup()
    render(<Harness onSelectSpy={onSelectSpy} initial={{ element: 'node', index: 1, id: 'work' }} />)
    await canvas()
    work().focus()
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(screen.getByLabelText('END end', { selector: '[data-x]' }))
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(screen.getByLabelText('START start', { selector: '[data-x]' }))
    await user.keyboard('{Escape}')
    expect(onSelectSpy).toHaveBeenLastCalledWith(null)
  })

  it('leaves Enter on a control button to the button', async () => {
    const onSelectSpy = vi.fn()
    const user = userEvent.setup()
    render(<Harness onSelectSpy={onSelectSpy} />)
    const region = await canvas()
    const zoomIn = region.querySelector<HTMLElement>('button[aria-label="zoom in"]')
    zoomIn?.focus()
    await user.keyboard('{Enter}')
    expect(onSelectSpy).not.toHaveBeenCalled()
  })
})

describe('WorkflowCanvas pointer', () => {
  it('selects a node or an edge on click', async () => {
    const onSelectSpy = vi.fn()
    const user = userEvent.setup()
    render(<Harness onSelectSpy={onSelectSpy} />)
    await canvas()
    await user.click(work())
    expect(onSelectSpy).toHaveBeenLastCalledWith({ element: 'node', index: 1, id: 'work' })
    await user.click(screen.getByLabelText('edge e2'))
    expect(onSelectSpy).toHaveBeenLastCalledWith({ element: 'edge', index: 1, id: 'e2' })
  })

  it('clears the selection on a click on the empty pane', async () => {
    const onSelectSpy = vi.fn()
    render(<Harness onSelectSpy={onSelectSpy} initial={{ element: 'node', index: 1, id: 'work' }} />)
    const region = await canvas()
    const pane = region.querySelector('.react-flow__pane')
    expect(pane).not.toBeNull()
    fireEvent.click(pane as Element)
    expect(onSelectSpy).toHaveBeenLastCalledWith(null)
  })

  it('has exactly one element in the tab order', async () => {
    render(<Harness />)
    const region = await canvas()
    const stops = [...region.querySelectorAll('[data-id][tabindex="0"]')].filter((el) =>
      /^[ne]\d+$/.test(el.getAttribute('data-id') ?? ''),
    )
    expect(stops).toHaveLength(1)
    expect(stops[0]).toBe(screen.getByLabelText('START start', { selector: '[data-x]' }))
  })
})

describe('WorkflowCanvas double-click and focus', () => {
  it('selects a node and activates it on double-click', async () => {
    const onActivate = vi.fn()
    const onSelectSpy = vi.fn()
    render(<Harness onActivate={onActivate} onSelectSpy={onSelectSpy} />)
    await canvas()
    await userEvent.setup().dblClick(work())
    const chosen = { element: 'node', index: 1, id: 'work' }
    expect(onSelectSpy).toHaveBeenLastCalledWith(chosen)
    expect(onActivate).toHaveBeenCalledOnce()
    expect(onActivate).toHaveBeenCalledWith(chosen)
  })

  it('does nothing more than select on double-click without onActivate', async () => {
    const onSelectSpy = vi.fn()
    render(<Harness onSelectSpy={onSelectSpy} />)
    await canvas()
    await userEvent.setup().dblClick(work())
    expect(onSelectSpy).toHaveBeenLastCalledWith({ element: 'node', index: 1, id: 'work' })
  })

  it('moves focus into the canvas on mount with autoFocus', async () => {
    render(<Harness autoFocus />)
    const region = await canvas()
    await waitFor(() => expect(region.contains(document.activeElement)).toBe(true))
  })

  it('leaves focus alone without autoFocus', async () => {
    render(<Harness />)
    const region = await canvas()
    expect(region.contains(document.activeElement)).toBe(false)
  })

  it('starts the roving focus at the selection', async () => {
    render(<Harness initial={{ element: 'node', index: 2, id: 'end' }} autoFocus />)
    await canvas()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('END end', { selector: '[data-x]' })))
  })

  it('focuses once per mount: a later change in the nodes leaves focus where it is', async () => {
    const bigger = buildWorkflowGraph({
      ...definition,
      nodes: [...definition.nodes, { id: 'extra', type: 'END' }],
    })
    const view = (g: typeof graph) => (
      <Theme>
        <button>elsewhere</button>
        <div style={{ width: 800, height: 600 }}>
          <WorkflowCanvas graph={g} layout={layoutWorkflow(g)} selection={null} onSelect={vi.fn()} autoFocus />
        </div>
      </Theme>
    )
    const { rerender } = render(view(graph))
    const region = await canvas()
    await waitFor(() => expect(region.contains(document.activeElement)).toBe(true))
    const outside = screen.getByRole('button', { name: 'elsewhere' })
    outside.focus()
    rerender(view(bigger))
    await screen.findByLabelText('END extra', { selector: '[data-x]' })
    expect(document.activeElement).toBe(outside)
  })
})
