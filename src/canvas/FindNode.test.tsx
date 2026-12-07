import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { FindNode } from '@/canvas/FindNode'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'

const graph = buildWorkflowGraph({
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'check_docs', type: 'TASK', task_template_id: 'tt-docs' },
    { id: 'check_payment', type: 'TASK' },
    { id: 'end', type: 'END' },
  ],
  edges: [],
})
const titles = new Map([
  [0, 'Start'],
  [1, 'Check documents'],
  [2, 'Check payment'],
  [3, 'End'],
])

function setup(hiddenIn: ReadonlyMap<number, number> = new Map()) {
  const onPick = vi.fn()
  const onClose = vi.fn()
  render(
    <Theme>
      <FindNode graph={graph} titles={titles} hiddenIn={hiddenIn} onPick={onPick} onClose={onClose} />
    </Theme>,
  )
  return { onPick, onClose, user: userEvent.setup(), box: screen.getByRole('combobox', { name: 'Find node' }) }
}

describe('FindNode', () => {
  it('takes focus and lists nothing until something is typed', () => {
    const { box } = setup()
    expect(box).toHaveFocus()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('lists the matches with their titles and ids, and picks one on a click', async () => {
    const { box, user, onPick } = setup()
    await user.type(box, 'check')
    const options = within(screen.getByRole('listbox')).getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['Check documentscheck_docs', 'Check paymentcheck_payment'])
    await user.click(options[1])
    expect(onPick).toHaveBeenCalledWith({ index: 2, id: 'check_payment', title: 'Check payment', inRegion: null })
  })

  it('moves through the matches with the arrow keys and picks the active one with Enter', async () => {
    const { box, user, onPick } = setup()
    await user.type(box, 'check')
    await user.keyboard('{ArrowDown}')
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true')
    expect(box).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[1].id)
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{ArrowUp}{ArrowUp}')
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 'check_docs' }))
  })

  it('says when nothing matches, and Enter then picks nothing', async () => {
    const { box, user, onPick } = setup()
    await user.type(box, 'zzz')
    expect(screen.getByText('No node matches “zzz”')).toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(onPick).not.toHaveBeenCalled()
  })

  it('closes on Escape', async () => {
    const { box, user, onClose } = setup()
    await user.type(box, 'ch')
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('says a match is inside a collapsed region', async () => {
    const { box, user } = setup(new Map([[1, 7]]))
    await user.type(box, 'documents')
    expect(screen.getByRole('option')).toHaveTextContent('in a collapsed region')
  })
})
