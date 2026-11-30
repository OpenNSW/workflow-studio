import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import { ErrorDetails } from '@/ui/ErrorDetails'

const show = (detail: string | null) =>
  render(
    <Theme>
      <ErrorDetails summary="This file isn’t valid JSON." detail={detail} />
    </Theme>,
  )

describe('ErrorDetails', () => {
  it('shows the sentence, and the raw text behind a closed Details', () => {
    const { container } = show('npqs/a.json: CloseBracketExpected')
    expect(screen.getByText('This file isn’t valid JSON.')).toBeInTheDocument()
    const details = container.querySelector('details')!
    expect(details.open).toBe(false)
    expect(details.querySelector('summary')).toHaveTextContent('Details')
    expect(details).toHaveTextContent('npqs/a.json: CloseBracketExpected')
  })

  it('has no Details without raw text', () => {
    expect(show(null).container.querySelector('details')).toBeNull()
    expect(show('').container.querySelector('details')).toBeNull()
  })
})
