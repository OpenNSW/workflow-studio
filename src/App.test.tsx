import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import type { StudioClient } from '@/client/studioClient'

const client: StudioClient = {
  open: vi.fn(() => Promise.reject(new Error('unused'))),
  create: vi.fn(() => Promise.reject(new Error('unused'))),
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('App', () => {
  it('shows the studio heading', () => {
    render(<App client={client} />)
    expect(screen.getByRole('heading', { name: 'Workflow Studio' })).toBeInTheDocument()
  })

  it('shows the open screen without a client and sends no request until the user opens a path', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    render(<App />)
    expect(screen.getByRole('button', { name: 'Open workspace' })).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('loads a link with a stray token in the fragment: ignores it and pre-fills ?workspace=', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    window.history.replaceState(null, '', '/?workspace=%2Fhome%2Fme%2Fartifacts#token=tok123')
    render(<App />)
    expect(screen.getByLabelText('Directory')).toHaveValue('/home/me/artifacts')
    expect(screen.queryByText('Opening workspace…')).not.toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('POSTs to the local API with only a JSON content type once the user opens a path', async () => {
    const fetchSpy = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { code: 'not_found', message: 'nothing there' } }), { status: 404 }),
      ),
    )
    vi.stubGlobal('fetch', fetchSpy)
    const user = userEvent.setup()
    render(<App initialPath="/nowhere" />)
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('nothing there')
    const [route, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit]
    expect(route).toBe('/api/workspace/open')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
  })
})
