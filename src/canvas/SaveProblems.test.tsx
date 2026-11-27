import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { SaveProblems, type SaveProblemsProps } from '@/canvas/SaveProblems'

function show(props: Partial<SaveProblemsProps>) {
  const all: SaveProblemsProps = {
    problems: [],
    saveError: null,
    reloadError: null,
    path: 'b/w.json',
    onShow: vi.fn(),
    onCopy: vi.fn(() => Promise.resolve()),
    onDiscard: vi.fn(),
    onReplaceLayout: vi.fn(),
    ...props,
  }
  const view = render(
    <Theme>
      <SaveProblems {...all} />
    </Theme>,
  )
  return { all, view }
}

const problem = {
  severity: 'error' as const,
  code: 'no_start',
  message: 'There is no START node',
  path: 'b/w.json',
  pointer: '/nodes',
}

describe('SaveProblems', () => {
  it('shows nothing when there is nothing to say', () => {
    const { view } = show({})
    expect(view.container.querySelector('[role="alert"]')).toBeNull()
  })

  it('lists a blocking problem in the workflow as a button that shows it, and others as text', async () => {
    const { all } = show({ problems: [problem, { ...problem, message: 'Other file', path: 'b/o.json' }] })
    expect(screen.getByRole('alert')).toHaveTextContent('Nothing was saved')
    await userEvent.setup().click(screen.getByRole('button', { name: 'There is no START node' }))
    expect(all.onShow).toHaveBeenCalledWith(problem)
    expect(screen.getByText(/Other file/)).toBeInTheDocument()
  })

  it('shows warnings without blocking', () => {
    show({ problems: [{ ...problem, severity: 'warning' }] })
    expect(screen.getByText(/Saved, with a warning/)).toBeInTheDocument()
  })

  it('offers copy and discard for a conflict, and says when copying failed', async () => {
    const user = userEvent.setup()
    const { all } = show({
      saveError: { message: 'changed', replaceLayout: false, conflict: true },
      onCopy: vi.fn(() => Promise.reject(new Error('no clipboard'))),
    })
    await user.click(screen.getByRole('button', { name: 'Copy my workflow JSON' }))
    expect(await screen.findByText(/Couldn’t copy: no clipboard/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Discard my edits and reload from disk' }))
    expect(all.onDiscard).toHaveBeenCalled()
  })

  it('offers to replace an invalid layout file, and shows a reload error', async () => {
    const { all } = show({
      saveError: { message: 'bad', replaceLayout: true, conflict: false },
      reloadError: 'Couldn’t reload: x',
    })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Replace the layout file and save' }))
    expect(all.onReplaceLayout).toHaveBeenCalled()
    expect(screen.getByText('Couldn’t reload: x')).toBeInTheDocument()
  })
})
