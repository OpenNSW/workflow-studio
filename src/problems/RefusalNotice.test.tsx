import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { RefusalNotice } from '@/problems/RefusalNotice'

const problem = (message: string) => ({ severity: 'error' as const, code: 'x', message, path: 'a.json', pointer: '' })

describe('RefusalNotice', () => {
  it('renders nothing without problems', () => {
    const { container } = render(
      <Theme>
        <RefusalNotice problems={[]} onShow={() => undefined} />
      </Theme>,
    )
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })

  it('alerts with the first problem and how many more there are, and shows the problems on request', async () => {
    const onShow = vi.fn()
    render(
      <Theme>
        <RefusalNotice problems={[problem('There is no START node'), problem('b'), problem('c')]} onShow={onShow} />
      </Theme>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Nothing was saved: There is no START node (and 2 more).')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show problems' }))
    expect(onShow).toHaveBeenCalledOnce()
  })
})
