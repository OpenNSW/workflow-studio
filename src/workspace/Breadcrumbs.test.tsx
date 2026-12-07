import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { Breadcrumbs } from '@/workspace/Breadcrumbs'

describe('Breadcrumbs', () => {
  it('makes every crumb but the last a button, and marks the last as the current page', async () => {
    const onActivate = vi.fn()
    render(
      <Theme>
        <Breadcrumbs crumbs={[{ label: 'npqs', onActivate }, { label: 'workflow-1' }]} />
      </Theme>,
    )
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(nav).getAllByRole('button')).toHaveLength(1)
    expect(within(nav).getByText('workflow-1')).toHaveAttribute('aria-current', 'page')
    await userEvent.setup().click(within(nav).getByRole('button', { name: 'npqs' }))
    expect(onActivate).toHaveBeenCalledOnce()
  })

  it('hides the separators from assistive technology', () => {
    render(
      <Theme>
        <Breadcrumbs crumbs={[{ label: 'a' }, { label: 'b' }, { label: 'c' }]} />
      </Theme>,
    )
    expect(screen.getAllByText('›')).toHaveLength(2)
    for (const separator of screen.getAllByText('›')) expect(separator).toHaveAttribute('aria-hidden', 'true')
  })

  it('renders a single crumb as the current page', () => {
    render(
      <Theme>
        <Breadcrumbs crumbs={[{ label: 'only' }]} />
      </Theme>,
    )
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText('only')).toHaveAttribute('aria-current', 'page')
  })

  it('renders a crumb without an action as text, not a button', () => {
    render(
      <Theme>
        <Breadcrumbs crumbs={[{ label: 'a', onActivate: () => undefined }, { label: 'label' }, { label: 'last' }]} />
      </Theme>,
    )
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(nav).getAllByRole('button')).toHaveLength(1)
    expect(within(nav).getByText('label')).not.toHaveAttribute('aria-current')
  })

  it('carries data-crumb from id when it is given, else from the label', () => {
    render(
      <Theme>
        <Breadcrumbs
          crumbs={[
            { label: 'same', onActivate: () => undefined },
            { label: 'same', id: 'task:same' },
          ]}
        />
      </Theme>,
    )
    const items = [...document.querySelectorAll('li[data-crumb]')]
    expect(items.map((li) => li.getAttribute('data-crumb'))).toEqual(['same', 'task:same'])
  })
})
