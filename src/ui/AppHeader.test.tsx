import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { AppHeader } from '@/ui/AppHeader'
import { AppChromeContext, type AppChrome } from '@/ui/appChrome'

function show(chrome: Partial<AppChrome> = {}, children?: string) {
  const value: AppChrome = { theme: 'system', onThemeChange: vi.fn(), onHome: null, edit: null, ...chrome }
  render(
    <Theme>
      <AppChromeContext.Provider value={value}>
        <AppHeader>{children}</AppHeader>
      </AppChromeContext.Provider>
    </Theme>,
  )
  return value
}

describe('AppHeader', () => {
  it('is the banner, with the title as a plain heading when there is nowhere home to go', () => {
    show({}, 'crumbs')
    const banner = screen.getByRole('banner')
    expect(within(banner).getByRole('heading', { name: 'Workflow Studio' })).toBeInTheDocument()
    expect(within(banner).queryByRole('link')).toBeNull()
    expect(banner).toHaveTextContent('crumbs')
  })

  it('makes the title a link home that calls onHome instead of following the address', async () => {
    const onHome = vi.fn()
    show({ onHome })
    const link = screen.getByRole('link', { name: 'Workflow Studio' })
    expect(link).toHaveAttribute('href', '#/')
    await userEvent.setup().click(link)
    expect(onHome).toHaveBeenCalledOnce()
  })

  it('offers Light, Dark and System as a radiogroup with the current one checked', async () => {
    const value = show({ theme: 'dark' })
    const group = screen.getByRole('radiogroup', { name: 'Theme' })
    expect(within(group).getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true')
    expect(within(group).getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'false')
    await userEvent.setup().click(within(group).getByRole('radio', { name: 'Light' }))
    expect(value.onThemeChange).toHaveBeenCalledWith('light')
  })

  it('moves the choice with the arrow keys, wrapping around', async () => {
    const value = show({ theme: 'system' })
    const user = userEvent.setup()
    screen.getByRole('radio', { name: 'System' }).focus()
    await user.keyboard('{ArrowRight}')
    expect(value.onThemeChange).toHaveBeenLastCalledWith('light')
    await user.keyboard('{ArrowLeft}')
    expect(value.onThemeChange).toHaveBeenLastCalledWith('dark')
  })

  it('has no Edit toggle on a screen without a view mode', () => {
    show({ edit: null })
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  })

  it('shows the Edit toggle pressed or not, and calls back when it is clicked', async () => {
    const onToggle = vi.fn()
    show({ edit: { on: false, onToggle } })
    const toggle = screen.getByRole('button', { name: 'Edit' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await userEvent.setup().click(toggle)
    expect(onToggle).toHaveBeenCalledOnce()
  })

  it('marks the Edit toggle as pressed when edit mode is on', () => {
    show({ edit: { on: true, onToggle: vi.fn() } })
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('opens the keyboard shortcuts from its button, and Close shuts them', async () => {
    show()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })
    expect(within(dialog).getByRole('region', { name: 'Canvas' })).toHaveTextContent('Focus mode')
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens the keyboard shortcuts on "?", but not while typing in a field', async () => {
    show()
    const user = userEvent.setup()
    const input = document.createElement('input')
    document.body.append(input)
    input.focus()
    await user.keyboard('?')
    expect(screen.queryByRole('dialog')).toBeNull()
    input.blur()
    await user.keyboard('?')
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
    input.remove()
  })
})
