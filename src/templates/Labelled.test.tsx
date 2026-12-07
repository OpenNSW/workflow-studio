import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import { Block, Labelled } from '@/templates/Labelled'

describe('Labelled and Block', () => {
  it('Labelled shows the title, the key as a caption, the control and an optional hint', () => {
    render(
      <Theme>
        <Labelled title="Type" name="type" hint="What it is">
          <input aria-label="type" />
        </Labelled>
      </Theme>,
    )
    expect(screen.getByText('Type')).toBeInTheDocument()
    expect(screen.getByText('type')).toBeInTheDocument()
    expect(screen.getByLabelText('type')).toBeInTheDocument()
    expect(screen.getByText('What it is')).toBeInTheDocument()
  })

  it('Labelled has no hint line without a hint', () => {
    const { container } = render(
      <Theme>
        <Labelled title="Type" name="type">
          <span />
        </Labelled>
      </Theme>,
    )
    expect(container.textContent).toBe('Typetype')
  })

  it('Block titles its children', () => {
    render(
      <Theme>
        <Block title="Who can read it">
          <p>inside</p>
        </Block>
      </Theme>,
    )
    expect(screen.getByText('Who can read it')).toBeInTheDocument()
    expect(screen.getByText('inside')).toBeInTheDocument()
  })
})
