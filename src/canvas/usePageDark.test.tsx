import { afterEach, describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { usePageDark } from '@/canvas/usePageDark'

function Probe() {
  return <p>{usePageDark() ? 'dark' : 'light'}</p>
}

afterEach(() => {
  document.documentElement.classList.remove('dark', 'dark-theme')
})

describe('usePageDark', () => {
  it('reads the class at the page root', () => {
    document.documentElement.classList.add('dark')
    render(<Probe />)
    expect(screen.getByText('dark')).toBeInTheDocument()
  })

  it('follows the class as it is added and removed, for Radix’s dark and dark-theme', async () => {
    render(<Probe />)
    expect(screen.getByText('light')).toBeInTheDocument()
    await act(async () => {
      document.documentElement.classList.add('dark-theme')
      await Promise.resolve()
    })
    expect(await screen.findByText('dark')).toBeInTheDocument()
    await act(async () => {
      document.documentElement.classList.remove('dark-theme')
      await Promise.resolve()
    })
    expect(await screen.findByText('light')).toBeInTheDocument()
    await act(async () => {
      document.documentElement.classList.add('dark')
      await Promise.resolve()
    })
    expect(await screen.findByText('dark')).toBeInTheDocument()
  })
})
