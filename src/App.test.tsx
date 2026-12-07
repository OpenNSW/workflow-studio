import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import { forgetSessionToken } from '@/client/sessionToken'
import type { StudioClient } from '@/client/studioClient'

const client: StudioClient = {
  open: vi.fn(() => Promise.reject(new Error('unused'))),
  create: vi.fn(() => Promise.reject(new Error('unused'))),
}

beforeEach(() => {
  forgetSessionToken()
  window.sessionStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('App', () => {
  it('shows the studio heading', () => {
    render(<App client={client} />)
    expect(screen.getByRole('heading', { name: 'Workflow Studio' })).toBeInTheDocument()
  })

  it('asks for the session token when the page has none, and sends no request', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    render(<App />)
    expect(screen.getByLabelText('Session token')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open workspace' })).not.toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('takes the token from the URL fragment, removes it from the address bar and pre-fills ?workspace=', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    window.history.replaceState(null, '', '/?workspace=%2Fhome%2Fme%2Fartifacts#token=tok123')
    render(<App />)
    expect(screen.getByLabelText('Directory')).toHaveValue('/home/me/artifacts')
    expect(window.location.hash).toBe('')
    expect(window.location.search).toBe('?workspace=%2Fhome%2Fme%2Fartifacts')
    expect(window.sessionStorage.getItem('workflow-studio.token')).toBe('tok123')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('sends the token with API requests once the user opens a path', async () => {
    const fetchSpy = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { code: 'not_found', message: 'nothing there' } }), { status: 404 }),
      ),
    )
    vi.stubGlobal('fetch', fetchSpy)
    window.history.replaceState(null, '', '/#token=tok123')
    const user = userEvent.setup()
    render(<App initialPath="/nowhere" />)
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('nothing there')
    const [route, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(route).toBe('/api/workspace/open')
    expect((init.headers as Record<string, string>)['X-Studio-Token']).toBe('tok123')
  })

  it('shows the workspace screen after the user enters a token by hand', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByLabelText('Session token'), 'typed-token')
    await user.click(screen.getByRole('button', { name: 'Use token' }))
    expect(screen.getByRole('button', { name: 'Open workspace' })).toBeInTheDocument()
    expect(window.sessionStorage.getItem('workflow-studio.token')).toBe('typed-token')
  })
})
