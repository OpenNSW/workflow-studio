// The address bar and the app: restoring a view from the address, writing the address as views change, and Back or
// Forward into another workspace.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import { forgetSessionToken } from '@/client/sessionToken'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import type { MemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { parseStudioUrl } from '@/app/studioUrl'
import { loadFixture, node, waitForNodes } from '@/test/acceptance/canvasApp'

const MACRO = 'npqs_visual_sample_draw'
const VIEW_HASH = `#/b=npqs;w=${MACRO}`
const enc = encodeURIComponent

beforeEach(() => {
  forgetSessionToken()
  window.sessionStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function clientFor(store: MemoryStore, rejectWith?: string): Promise<StudioClient> {
  const workspace = await openWorkspace(store)
  return {
    open: vi.fn((path: string) =>
      rejectWith === undefined
        ? Promise.resolve<OpenedWorkspace>({ root: path, selectedBundle: 'npqs', store, workspace })
        : Promise.reject(new Error(rejectWith)),
    ),
    create: vi.fn(() => Promise.reject(new Error('unused'))),
  }
}

describe('restoring from the address', () => {
  it('opens the named workspace and shows the views in the address, without moving the address', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const client = await clientFor(store)
    const url = `/?workspace=${enc('/ws')}${VIEW_HASH};sel=n1.review_application;tab=selection`
    window.history.replaceState(null, '', url)
    render(<App client={client} />)
    expect(screen.getByText('Opening workspace…')).toBeInTheDocument()
    const canvas = await screen.findByRole('region', { name: 'Workflow canvas' })
    await waitForNodes(canvas, 'TASK review_application')
    expect(client.open).toHaveBeenCalledWith('/ws')
    expect(node(canvas, 'TASK review_application')).toHaveClass('selected')
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(url)
  })

  it('says why a workspace can’t be reopened, shows the open screen and drops the views from the address', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const client = await clientFor(store, 'the folder moved')
    window.history.replaceState(null, '', `/?workspace=${enc('/ws')}${VIEW_HASH}`)
    render(<App client={client} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t reopen /ws: the folder moved')
    expect(screen.getByRole('button', { name: 'Open workspace' })).toBeInTheDocument()
    expect(window.location.hash).toBe('')
    expect(window.location.search).toBe(`?workspace=${enc('/ws')}`)
  })

  it('shows the open form, without opening anything, when the caller names the workspace to start at', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const client = await clientFor(store)
    window.history.replaceState(null, '', `/?workspace=${enc('/ws')}${VIEW_HASH}`)
    render(<App client={client} initialPath="/elsewhere" />)
    expect(screen.getByRole('button', { name: 'Open workspace' })).toBeInTheDocument()
    expect(client.open).not.toHaveBeenCalled()
  })

  it('waits for a session token before it reopens, and sends no request meanwhile', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    window.history.replaceState(null, '', `/?workspace=${enc('/ws')}${VIEW_HASH}`)
    render(<App />)
    expect(screen.getByLabelText('Session token')).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('writing the address', () => {
  it('names the workspace once it is open, and adds an entry for each view opened', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const client = await clientFor(store)
    const user = userEvent.setup()
    render(<App client={client} initialPath="/ws" />)
    expect(window.location.search).toBe('')
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    await screen.findByText('npqs')
    await waitFor(() => expect(parseStudioUrl(window.location).workspace).toBe('/ws'))
    const before = window.history.length
    await user.click(await screen.findByRole('button', { name: MACRO }))
    await screen.findByRole('region', { name: 'Workflow canvas' })
    expect(window.history.length).toBe(before + 1)
    expect(parseStudioUrl(window.location).entries.map((e) => e.id)).toEqual([MACRO])
  })

  it('goes back to the open screen’s address when the workspace is closed', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const client = await clientFor(store)
    const user = userEvent.setup()
    render(<App client={client} initialPath="/ws" />)
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    await screen.findByText('npqs')
    await user.click(screen.getByRole('button', { name: 'Switch workspace' }))
    await waitFor(() => expect(parseStudioUrl(window.location).workspace).toBeNull())
  })
})

describe('Back and Forward into another workspace', () => {
  it('opens that workspace and shows the views in its address', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const client = await clientFor(store)
    window.history.replaceState(null, '', `/?workspace=${enc('/other')}${VIEW_HASH}`)
    window.history.pushState(null, '', `/?workspace=${enc('/ws')}${VIEW_HASH}`)
    render(<App client={client} />)
    await screen.findByRole('region', { name: 'Workflow canvas' })
    expect(client.open).toHaveBeenCalledWith('/ws')
    act(() => window.history.back())
    await waitFor(() => expect(client.open).toHaveBeenCalledWith('/other'))
    await waitFor(() => expect(parseStudioUrl(window.location).workspace).toBe('/other'))
    expect(await screen.findByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
  })
})
