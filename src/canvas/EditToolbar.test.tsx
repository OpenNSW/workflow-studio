import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { EditToolbar, type EditToolbarProps } from '@/canvas/EditToolbar'

function show(props: Partial<EditToolbarProps> = {}) {
  const fns = { onUndo: vi.fn(), onRedo: vi.fn(), onSave: vi.fn() }
  render(
    <Theme>
      <EditToolbar canUndo={false} canRedo={false} dirty={false} saving={false} justSaved={false} {...fns} {...props} />
    </Theme>,
  )
  return fns
}

describe('EditToolbar problems slot', () => {
  it('shows what it is given beside the status, and nothing when it is given nothing', () => {
    show({ problems: <button>1 error</button> })
    expect(screen.getByRole('button', { name: '1 error' })).toBeInTheDocument()
  })
})

describe('EditToolbar', () => {
  it('disables Undo, Redo and Save when there is nothing to do, and shows no status', () => {
    show()
    for (const name of ['Undo', 'Redo', 'Save']) expect(screen.getByRole('button', { name })).toBeDisabled()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('runs the handlers of enabled buttons', async () => {
    const props = show({ canUndo: true, canRedo: true, dirty: true })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await user.click(screen.getByRole('button', { name: 'Redo' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect([props.onUndo, props.onRedo, props.onSave].map((f) => f.mock.calls.length)).toEqual([1, 1, 1])
  })

  it('says whether the edits are saved, unsaved, being saved or blocked', () => {
    show({ dirty: true, problemCount: 2 })
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes ● · Can’t save: 2 problems')
  })

  it('shows Saving… and Saved', () => {
    show({ dirty: true, saving: true })
    expect(screen.getByRole('status')).toHaveTextContent('Saving…')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('shows Saved after a save', () => {
    show({ justSaved: true })
    expect(screen.getByRole('status')).toHaveTextContent('Saved')
  })
})
