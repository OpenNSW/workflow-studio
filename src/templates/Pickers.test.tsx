import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { PickerField, TextRow } from '@/templates/Pickers'

describe('PickerField', () => {
  it('names the input by its key, marks it with its pointer and suggests its options', () => {
    render(
      <Theme>
        <PickerField
          name="workflow_id"
          pointer="/workflow_id"
          title="Workflow"
          value="a"
          options={['a', 'b']}
          onCommit={() => null}
          required
        />
      </Theme>,
    )
    const input = screen.getByLabelText('workflow_id')
    expect(input).toHaveAttribute('data-pointer', '/workflow_id')
    expect(input).toHaveAttribute('aria-required', 'true')
    const list = document.getElementById(input.getAttribute('list') ?? '')
    expect([...(list?.querySelectorAll('option') ?? [])].map((o) => o.getAttribute('value'))).toEqual(['a', 'b'])
    expect(screen.getByText('Workflow')).toBeInTheDocument()
  })

  it('commits typed text', async () => {
    const onCommit = vi.fn(() => null)
    render(
      <Theme>
        <PickerField name="k" pointer="/k" title="K" value="" options={[]} onCommit={onCommit} />
      </Theme>,
    )
    await userEvent.setup().type(screen.getByLabelText('k'), 'x{Enter}')
    expect(onCommit).toHaveBeenCalledWith('x')
  })
})

describe('TextRow', () => {
  it('shows a title, the key as a caption and a hint, and marks the input with its pointer', () => {
    render(
      <Theme>
        <TextRow
          name="draft.command"
          pointer="/draft/command"
          title="Draft command"
          value="v"
          hint="A hint"
          onCommit={() => null}
        />
      </Theme>,
    )
    expect(screen.getByLabelText('draft.command')).toHaveAttribute('data-pointer', '/draft/command')
    expect(screen.getByText('Draft command')).toBeInTheDocument()
    expect(screen.getByText('draft.command')).toBeInTheDocument()
    expect(screen.getByText('A hint')).toBeInTheDocument()
  })

  it('shows a refusal under the field', async () => {
    render(
      <Theme>
        <TextRow name="k" pointer="/k" title="K" value="" onCommit={() => ({ message: 'nope' })} />
      </Theme>,
    )
    await userEvent.setup().type(screen.getByLabelText('k'), 'x{Enter}')
    expect(screen.getByText('nope')).toBeInTheDocument()
  })
})
