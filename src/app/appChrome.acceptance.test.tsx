// Acceptance tests for #21b F9, F14 and F15: the shared header (banner landmark) with the Home link and the theme
// radiogroup, and the theme choice in src/app/theme.ts. The app runs over a memory store holding
// test/fixtures/acceptance/workspace-npqs (see SOURCES.md there); only the StudioClient is faked. `matchMedia`, which
// jsdom lacks, is stubbed; browser storage is blocked in one unit case.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import type { StudioClient } from '@/client/studioClient'
import { readThemeChoice, resolveAppearance, writeThemeChoice } from '@/app/theme'
import {
  findCanvas,
  loadFixture,
  openWorkflow,
  renderOpenedApp,
  waitForNodes,
  workflowButton,
} from '@/test/acceptance/canvasApp'
import { commitField, showsDirty } from '@/test/acceptance/editorApp'

const THEME_KEY = 'workflow-studio.theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

/** A `matchMedia` whose dark-scheme query matches `dark`; `setDark` changes it and fires `change` to every listener. */
function stubMatchMedia(dark: boolean): { setDark: (next: boolean) => void } {
  let matches = dark
  const listeners = new Set<(e: MediaQueryListEvent) => void>()
  const lists: { media: string; onchange: ((e: MediaQueryListEvent) => void) | null }[] = []
  vi.stubGlobal('matchMedia', (media: string) => {
    const list = {
      media,
      get matches() {
        return media === DARK_QUERY && matches
      },
      onchange: null as ((e: MediaQueryListEvent) => void) | null,
      addEventListener: (_type: string, l: (e: MediaQueryListEvent) => void) => {
        if (media === DARK_QUERY) listeners.add(l)
      },
      removeEventListener: (_type: string, l: (e: MediaQueryListEvent) => void) => listeners.delete(l),
      addListener: (l: (e: MediaQueryListEvent) => void) => {
        if (media === DARK_QUERY) listeners.add(l)
      },
      removeListener: (l: (e: MediaQueryListEvent) => void) => listeners.delete(l),
      dispatchEvent: () => true,
    }
    lists.push(list)
    return list
  })
  return {
    setDark: (next) => {
      matches = next
      const event = { matches: next, media: DARK_QUERY } as MediaQueryListEvent
      for (const l of [...listeners]) l(event)
      for (const list of lists) if (list.media === DARK_QUERY) list.onchange?.(event)
    },
  }
}

function themeRadio(name: 'Light' | 'Dark' | 'System'): HTMLElement {
  const group = within(screen.getByRole('banner')).getByRole('radiogroup', { name: 'Theme' })
  return within(group).getByRole('radio', { name })
}

const html = (): HTMLElement => document.documentElement

beforeEach(() => {
  html().classList.remove('dark', 'light')
  html().style.colorScheme = ''
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  html().classList.remove('dark', 'light')
  html().style.colorScheme = ''
})

describe('F14 (unit): theme choice', () => {
  it('F14: resolveAppearance follows the OS only under System', () => {
    expect(resolveAppearance('system', true)).toBe('dark')
    expect(resolveAppearance('system', false)).toBe('light')
    expect(resolveAppearance('light', true)).toBe('light')
    expect(resolveAppearance('dark', false)).toBe('dark')
  })

  it('F14: the default is System; a written choice is read back', () => {
    expect(readThemeChoice()).toBe('system')
    writeThemeChoice('dark')
    expect(readThemeChoice()).toBe('dark')
    writeThemeChoice('light')
    expect(readThemeChoice()).toBe('light')
  })

  it('F14: a stored value that isn’t a choice reads as System', () => {
    localStorage.setItem(THEME_KEY, 'purple')
    expect(readThemeChoice()).toBe('system')
  })

  it('F14: with storage blocked, the choice reads as System and writing doesn’t throw', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    expect(() => writeThemeChoice('dark')).not.toThrow()
    expect(readThemeChoice()).toBe('system')
  })
})

describe('F14: the theme follows the OS under System and the radiogroup sets it', () => {
  it('F14: System with a dark OS sets class dark and colorScheme dark; a change to light flips both; Light is stored', async () => {
    const media = stubMatchMedia(true)
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')

    expect(themeRadio('System')).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(html().classList.contains('dark')).toBe(true))
    expect(html().classList.contains('light')).toBe(false)
    expect(html().style.colorScheme).toBe('dark')

    act(() => media.setDark(false))
    await waitFor(() => expect(html().classList.contains('light')).toBe(true))
    expect(html().classList.contains('dark')).toBe(false)
    expect(html().style.colorScheme).toBe('light')

    act(() => media.setDark(true))
    await waitFor(() => expect(html().classList.contains('dark')).toBe(true))

    await user.click(themeRadio('Light'))
    expect(themeRadio('Light')).toHaveAttribute('aria-checked', 'true')
    expect(themeRadio('System')).toHaveAttribute('aria-checked', 'false')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    await waitFor(() => expect(html().classList.contains('light')).toBe(true))
    expect(html().classList.contains('dark')).toBe(false)
    expect(html().style.colorScheme).toBe('light')

    // Light holds when the OS changes.
    act(() => media.setDark(true))
    expect(html().classList.contains('light')).toBe(true)
    expect(html().classList.contains('dark')).toBe(false)
  })

  it('F14: Dark sets class dark even with a light OS', async () => {
    stubMatchMedia(false)
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    await user.click(themeRadio('Dark'))
    expect(themeRadio('Dark')).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(html().classList.contains('dark')).toBe(true))
    expect(html().style.colorScheme).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
  })
})

describe('F15: one header on every screen', () => {
  it('F15: the banner with the radiogroup "Theme" is on the start, workspace and canvas screens', async () => {
    stubMatchMedia(false)
    const { store, workspace } = await loadFixture('workspace-npqs')
    const client: StudioClient = {
      open: vi.fn(() => Promise.resolve({ root: '/ws', selectedBundle: 'npqs', store, workspace })),
      create: vi.fn(() => Promise.reject(new Error('create is not part of these tests'))),
    }
    const user = userEvent.setup()
    render(<App client={client} initialPath="/ws" />)

    const start = screen.getByRole('banner')
    expect(within(start).getByRole('radiogroup', { name: 'Theme' })).toBeInTheDocument()
    expect(within(start).getByRole('heading', { name: 'Workflow Studio' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    await waitFor(() => expect(workflowButton('npqs_visual_sample_draw')).toBeInTheDocument())
    expect(screen.getAllByRole('banner')).toHaveLength(1)
    expect(within(screen.getByRole('banner')).getByRole('radiogroup', { name: 'Theme' })).toBeInTheDocument()

    const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(canvas, 'START start')
    expect(screen.getAllByRole('banner')).toHaveLength(1)
    expect(within(screen.getByRole('banner')).getByRole('radiogroup', { name: 'Theme' })).toBeInTheDocument()
  })
})

describe('F9: the app title is a Home link on artifact screens', () => {
  it('F9: on the workspace screen the title is no link; on a canvas, "Workflow Studio" goes back to the workspace', async () => {
    stubMatchMedia(false)
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    expect(within(screen.getByRole('banner')).queryByRole('link', { name: 'Workflow Studio' })).toBeNull()

    const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(canvas, 'START start')
    const home = within(screen.getByRole('banner')).getByRole('link', { name: 'Workflow Studio' })
    expect(home).toHaveAttribute('href', '#/')
    await user.click(home)
    await waitFor(() => expect(workflowButton('npqs_visual_sample_draw')).toBeInTheDocument())
    expect(screen.queryByRole('region', { name: 'Workflow canvas' })).toBeNull()
  })

  it('F9: with unsaved edits, the Home link asks first; Keep editing stays; Discard changes goes home', async () => {
    stubMatchMedia(false)
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')
    const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
    await waitForNodes(canvas, 'START start')
    await commitField(user, 'Workflow name', 'Edited flow')
    await waitFor(() => expect(showsDirty()).toBe(true))

    const home = (): HTMLElement => within(screen.getByRole('banner')).getByRole('link', { name: 'Workflow Studio' })
    await user.click(home())
    let ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
    await user.click(within(ask).getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(await findCanvas()).toBeInTheDocument()
    expect(showsDirty()).toBe(true)

    await user.click(home())
    ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
    await user.click(within(ask).getByRole('button', { name: 'Discard changes' }))
    await waitFor(() => expect(workflowButton('npqs_visual_sample_draw')).toBeInTheDocument())
    expect(screen.queryByRole('region', { name: 'Workflow canvas' })).toBeNull()
  })
})
