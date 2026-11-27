import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { ScreenErrorBoundary } from '@/workspace/ScreenErrorBoundary'

function Screen({ explode }: { explode: boolean }) {
  if (explode) throw new Error('boom')
  return <p>screen is up</p>
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ScreenErrorBoundary', () => {
  it('renders its children when nothing throws', () => {
    render(
      <Theme>
        <ScreenErrorBoundary attempt={0} onRetry={vi.fn()} onBack={vi.fn()}>
          <Screen explode={false} />
        </ScreenErrorBoundary>
      </Theme>,
    )
    expect(screen.getByText('screen is up')).toBeInTheDocument()
  })

  it('shows the error with retry and back actions that call their handlers', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const onRetry = vi.fn()
    const onBack = vi.fn()
    const user = userEvent.setup()
    render(
      <Theme>
        <ScreenErrorBoundary attempt={0} onRetry={onRetry} onBack={onBack}>
          <Screen explode />
        </ScreenErrorBoundary>
      </Theme>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('boom')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await user.click(screen.getByRole('button', { name: 'Back to the workspace' }))
    expect(onRetry).toHaveBeenCalledOnce()
    expect(onBack).toHaveBeenCalledOnce()
  })

  it('renders its children again when the attempt changes, and not before', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const tree = (attempt: number, explode: boolean) => (
      <Theme>
        <ScreenErrorBoundary attempt={attempt} onRetry={vi.fn()} onBack={vi.fn()}>
          <Screen explode={explode} />
        </ScreenErrorBoundary>
      </Theme>
    )
    const { rerender } = render(tree(0, true))
    rerender(tree(0, false))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    rerender(tree(1, false))
    expect(screen.getByText('screen is up')).toBeInTheDocument()
  })
})
