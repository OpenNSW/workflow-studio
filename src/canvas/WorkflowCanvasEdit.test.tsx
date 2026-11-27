import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { PALETTE_MIME, WorkflowCanvas, type CanvasEditHandlers } from '@/canvas/WorkflowCanvas'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'work', type: 'TASK', task_template_id: 'tt' },
  ],
  edges: [{ id: 'e1', source_id: 'start', target_id: 'work' }],
}
const graph = buildWorkflowGraph(definition)
const layout = layoutWorkflow(graph)

function handlers() {
  const spies = { onDrag: vi.fn(), onDragEnd: vi.fn(), onConnect: vi.fn(), onEditKey: vi.fn(), onPaletteDrop: vi.fn() }
  const edit: CanvasEditHandlers = { ...spies }
  return { ...edit, spies }
}

async function show(
  edit?: CanvasEditHandlers,
  extra: { focusRequest?: { element: 'node'; index: number; id: string }; empty?: boolean } = {},
) {
  const g = extra.empty ? buildWorkflowGraph({ id: 'e', nodes: [], edges: [] }) : graph
  const l = extra.empty ? layoutWorkflow(g) : layout
  render(
    <Theme>
      <div style={{ width: 800, height: 600 }}>
        <WorkflowCanvas
          graph={g}
          layout={l}
          selection={null}
          onSelect={() => {}}
          edit={edit}
          focusRequest={extra.focusRequest}
          autoFocus
        />
      </div>
    </Theme>,
  )
  const region = await screen.findByRole('region', { name: 'Workflow canvas' })
  if (!extra.empty) await waitFor(() => expect(region.querySelector('[data-x]')).not.toBeNull())
  return region
}

const work = () => screen.getByLabelText('TASK work', { selector: '[data-x]' })

describe('WorkflowCanvas editing keys', () => {
  it('reports Delete and Alt+arrow on the focused element', async () => {
    const edit = handlers()
    const user = userEvent.setup()
    await show(edit)
    work().focus()
    await user.keyboard('{Delete}')
    expect(edit.spies.onEditKey).toHaveBeenLastCalledWith({ kind: 'delete' }, { element: 'node', index: 1, id: 'work' })
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}')
    expect(edit.spies.onEditKey).toHaveBeenLastCalledWith(
      { kind: 'move', dx: 10, dy: 0 },
      { element: 'node', index: 1, id: 'work' },
    )
  })

  it('ignores the editing keys without edit handlers', async () => {
    const user = userEvent.setup()
    await show()
    work().focus()
    await user.keyboard('{Delete}')
    expect(screen.getByLabelText('TASK work', { selector: '[data-x]' })).toBeInTheDocument()
  })
})

describe('WorkflowCanvas palette drops', () => {
  const dropOn = (region: HTMLElement, types: string[], data: Record<string, string>) =>
    fireEvent.drop(region, {
      clientX: 5,
      clientY: 6,
      dataTransfer: { types, getData: (t: string) => data[t] ?? '' },
    })

  it('reports a palette entry dropped on the canvas with a flow position', async () => {
    const edit = handlers()
    const region = await show(edit)
    dropOn(region, [PALETTE_MIME], { [PALETTE_MIME]: 'node:TASK' })
    expect(edit.spies.onPaletteDrop).toHaveBeenCalledTimes(1)
    const [key, at] = edit.spies.onPaletteDrop.mock.calls[0] as [string, { x: number; y: number }]
    expect(key).toBe('node:TASK')
    // jsdom has no layout, so the flow position is not a usable number here.
    expect([typeof at.x, typeof at.y]).toEqual(['number', 'number'])
  })

  it('ignores other drops, an empty key and drops on a canvas that can’t edit', async () => {
    const edit = handlers()
    const region = await show(edit)
    dropOn(region, ['text/plain'], { 'text/plain': 'x' })
    dropOn(region, [PALETTE_MIME], { [PALETTE_MIME]: '' })
    expect(edit.spies.onPaletteDrop).not.toHaveBeenCalled()
  })

  it('accepts a palette drag over it only when it can edit', async () => {
    const region = await show(handlers())
    const over = new Event('dragover', { bubbles: true, cancelable: true })
    Object.defineProperty(over, 'dataTransfer', { value: { types: [PALETTE_MIME], dropEffect: 'none' } })
    region.dispatchEvent(over)
    expect(over.defaultPrevented).toBe(true)
  })
})

describe('WorkflowCanvas focus', () => {
  it('moves DOM focus to a requested element when focus is on the canvas or lost', async () => {
    await show(handlers(), { focusRequest: { element: 'node', index: 1, id: 'work' } })
    await waitFor(() => expect(document.activeElement).toBe(work()))
  })

  it('does not pull focus from outside the canvas', async () => {
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    render(
      <Theme>
        <div style={{ width: 800, height: 600 }}>
          <WorkflowCanvas
            graph={graph}
            layout={layout}
            selection={null}
            onSelect={() => {}}
            edit={handlers()}
            focusRequest={{ element: 'node', index: 1, id: 'work' }}
          />
        </div>
      </Theme>,
    )
    await screen.findByRole('region', { name: 'Workflow canvas' })
    await waitFor(() => expect(document.querySelector('[data-id="n1"]')).not.toBeNull())
    expect(document.activeElement).toBe(outside)
    outside.remove()
  })

  it('does not take focus again once an empty workflow has had it', async () => {
    await show(handlers(), { empty: true })
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    await new Promise((r) => setTimeout(r, 20))
    expect(document.activeElement).toBe(outside)
    outside.remove()
  })
})
