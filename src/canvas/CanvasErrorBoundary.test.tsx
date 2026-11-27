import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import { CanvasErrorBoundary } from '@/canvas/CanvasErrorBoundary'

function Bomb({ explode }: { explode: boolean }) {
  if (explode) throw new Error('layout exploded')
  return <p>canvas is fine</p>
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('CanvasErrorBoundary', () => {
  it('renders its children when nothing throws', () => {
    render(
      <Theme>
        <CanvasErrorBoundary>
          <Bomb explode={false} />
        </CanvasErrorBoundary>
      </Theme>,
    )
    expect(screen.getByText('canvas is fine')).toBeInTheDocument()
  })

  it('shows what went wrong and logs it when a child throws', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    render(
      <Theme>
        <CanvasErrorBoundary>
          <Bomb explode />
        </CanvasErrorBoundary>
      </Theme>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('The canvas couldn’t render: layout exploded')
    expect(log).toHaveBeenCalled()
  })

  it('tries the canvas again when the reset key changes, and not before', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const tree = (key: number, explode: boolean) => (
      <Theme>
        <CanvasErrorBoundary resetKey={key}>
          <Bomb explode={explode} />
        </CanvasErrorBoundary>
      </Theme>
    )
    const { rerender } = render(tree(1, true))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    rerender(tree(1, false))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    rerender(tree(2, false))
    expect(screen.getByText('canvas is fine')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
