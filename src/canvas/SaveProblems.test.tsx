import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { SaveProblems, type SaveProblemsProps } from '@/canvas/SaveProblems'

function show(props: Partial<SaveProblemsProps>) {
  const all: SaveProblemsProps = { blocking: [], notes: [], path: 'b/w.json', onShow: vi.fn(), ...props }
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
    const { all } = show({ blocking: [problem, { ...problem, message: 'Other file', path: 'b/o.json' }] })
    expect(screen.getByRole('alert')).toHaveTextContent('Nothing was saved')
    await userEvent.setup().click(screen.getByRole('button', { name: 'There is no START node' }))
    expect(all.onShow).toHaveBeenCalledWith(problem)
    expect(screen.getByText(/Other file/)).toBeInTheDocument()
  })

  it('words what did not block as a note on a save that went through, not as a refusal', () => {
    show({ notes: [{ ...problem, severity: 'warning', message: 'Slow branch' }, problem] })
    expect(screen.getByText(/Saved\. The check also found/)).toHaveTextContent('Slow branch; There is no START node')
    expect(screen.queryByText(/Nothing was saved/)).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
