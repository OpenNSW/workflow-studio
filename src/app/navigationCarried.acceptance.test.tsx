// Carried from 21a's reviews: "Keep editing" on a crumb's discard dialog ends a Back that was waiting for a save; a
// failed reopen prefills the open form with the path that failed; a reopen that finishes after a newer request is
// ignored (two workspaces that show different views, so a late reopen would be visible); a navigation supersedes a
// waiting Back. The app runs over memory stores holding test/fixtures/acceptance/workspace-npqs and
// workspace-tnsw-npqs (see SOURCES.md in each); only the StudioClient is faked. Saves wait on this file's own gate.
import { describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import type { MemoryStore } from '@/domain/memoryStore'
import { StudioError, type Change, type ChangeResult } from '@/domain/storage'
import { openWorkspace } from '@/domain/workspace'
import { parseStudioUrl } from '@/app/studioUrl'
import {
  findCanvas,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  ROOT,
  waitForNodes,
} from '@/test/acceptance/canvasApp'
import { crumbButton, openTaskButton } from '@/test/acceptance/drilldownApp'
import { clearSelection, commitField, showsDirty, toolbarButton } from '@/test/acceptance/editorApp'
import { choosePanelTab } from '@/test/acceptance/panelApp'
import { spyStore } from '@/test/acceptance/spyStore'

const UI = 30_000
const MACRO = 'npqs_visual_sample_draw'
const AT_SITE = 'npqs-visual-sample-draw-at-site'
const enc = encodeURIComponent
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const dialog = () => screen.queryByRole('alertdialog')

/** A store whose saves each wait for their own release, in order; `release('fail')` refuses one with an io error. */
function gatedSaves(inner: MemoryStore) {
  const waiting: ((outcome: 'ok' | 'fail') => void)[] = []
  const { store, calls } = spyStore(inner, {
    applyChange: async (change: Change): Promise<ChangeResult> => {
      const outcome = await new Promise<'ok' | 'fail'>((resolve) => waiting.push(resolve))
      if (outcome === 'fail') throw new StudioError('io', 'The disk is full')
      return inner.applyChange(change)
    },
  })
  const release = (outcome: 'ok' | 'fail') => {
    const next = waiting.shift()
    if (next === undefined) throw new Error('no save is waiting')
    next(outcome)
  }
  return { store, calls, release }
}

/** The macro, then its review task with an edited name; Save is pressed and waits on the gate. */
async function savingTask() {
  const { store: inner } = await loadFixture('workspace-npqs')
  const gated = gatedSaves(inner)
  const { user } = await renderOpenedApp(gated.store, 'npqs')
  const macro = await openWorkflow(user, MACRO)
  await waitForNodes(macro, 'TASK review_application')
  await user.click(node(macro, 'TASK review_application'))
  await user.click(openTaskButton())
  const canvas = await findCanvas()
  await waitForNodes(canvas, 'TASK userform')
  choosePanelTab('Selection')
  await commitField(user, 'Workflow name', 'Edited task flow')
  await waitFor(() => expect(showsDirty()).toBe(true))
  const taskUrl = window.location.href
  await user.click(toolbarButton('Save'))
  await waitFor(() => expect(gated.calls).toHaveLength(1))
  return { ...gated, user, taskUrl }
}

describe('Carried: Keep editing on a crumb’s dialog ends a waiting Back', () => {
  it(
    'Carried: Back during a save, a crumb, a failed save and Keep editing; a later Back during a save holds the URL again',
    async () => {
      const { user, release, calls, taskUrl } = await savingTask()
      act(() => window.history.back())
      await pause(50)
      await user.click(crumbButton(MACRO))
      act(() => release('fail'))
      const ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Keep editing' }))
      await waitFor(() => expect(dialog()).toBeNull())
      expect(showsDirty()).toBe(true)
      await waitForNodes(await findCanvas(), 'TASK userform')

      await user.click(toolbarButton('Save'))
      await waitFor(() => expect(calls).toHaveLength(2))
      const push = vi.spyOn(window.history, 'pushState')
      try {
        act(() => window.history.back())
        await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
        expect(window.location.href).toBe(taskUrl)
      } finally {
        push.mockRestore()
        act(() => release('ok'))
        // The Back that waited finishes with history steps of its own; let them land before the next test starts.
        await pause(200)
      }
    },
    UI,
  )
})

describe('Carried: a navigation resets a waiting Back', () => {
  it(
    'Carried: Back during save 1, a crumb, save 1 ends, then Back during save 2 holds the URL with one push',
    async () => {
      const { user, release, calls } = await savingTask()
      act(() => window.history.back())
      await pause(50)
      await user.click(crumbButton(MACRO))
      act(() => release('ok'))
      await waitFor(() => expect(parseStudioUrl(window.location).entries.map((e) => e.id)).toEqual([MACRO]))
      const macro = await findCanvas()
      await waitForNodes(macro, 'TASK review_application')
      expect(dialog()).toBeNull()

      await clearSelection(user, macro, 'TASK review_application')
      await commitField(user, 'Workflow name', 'Edited macro')
      await waitFor(() => expect(showsDirty()).toBe(true))
      const macroUrl = window.location.href
      await user.click(toolbarButton('Save'))
      await waitFor(() => expect(calls).toHaveLength(2))
      const push = vi.spyOn(window.history, 'pushState')
      try {
        act(() => window.history.back())
        await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
        expect(window.location.href).toBe(macroUrl)
        await pause(50)
        expect(push).toHaveBeenCalledTimes(1)
      } finally {
        push.mockRestore()
        act(() => release('ok'))
        // The Back that waited finishes with history steps of its own; let them land before the next test starts.
        await pause(200)
      }
    },
    UI,
  )
})

describe('Carried: a failed reopen prefills the open form', () => {
  it('Carried: reopening the address’s workspace fails; the Directory field holds that path', async () => {
    const client: StudioClient = {
      open: vi.fn(() => Promise.reject(new Error('the folder moved'))),
      create: vi.fn(() => Promise.reject(new Error('unused'))),
    }
    window.history.replaceState(null, '', `/?workspace=${enc('/ws')}#/b=npqs;w=${MACRO}`)
    render(<App client={client} initialPath="/typed/earlier" />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t reopen /ws: the folder moved')
    expect(screen.getByLabelText('Directory')).toHaveValue('/ws')
  })

  it(
    'Carried: Back into a workspace that can’t be reopened shows the open form with that path, not the one typed',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const workspace = await openWorkspace(store)
      const open = vi.fn((path: string) =>
        path === '/other'
          ? Promise.reject(new Error('the folder moved'))
          : Promise.resolve<OpenedWorkspace>({ root: path, selectedBundle: 'npqs', store, workspace }),
      )
      const client: StudioClient = { open, create: vi.fn(() => Promise.reject(new Error('unused'))) }
      window.history.replaceState(null, '', `/?workspace=${enc('/other')}#/b=npqs;w=${MACRO}`)
      window.history.pushState(null, '', '/')
      const user = userEvent.setup()
      render(<App client={client} initialPath={ROOT} />)
      await user.click(screen.getByRole('button', { name: 'Open workspace' }))
      await screen.findByText('npqs')
      await waitFor(() => expect(parseStudioUrl(window.location).workspace).toBe(ROOT))
      act(() => window.history.back())
      expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t reopen /other: the folder moved')
      expect(screen.getByLabelText('Directory')).toHaveValue('/other')
    },
    UI,
  )
})

describe('Carried: a stale reopen loses to a newer request', () => {
  it(
    'Carried: with two workspaces that show different views, a late reopen of the first doesn’t replace the second',
    async () => {
      const slowFixture = await loadFixture('workspace-npqs')
      const fastFixture = await loadFixture('workspace-tnsw-npqs')
      let releaseSlow: () => void = () => {}
      const slow = new Promise<void>((resolve) => {
        releaseSlow = resolve
      })
      const open = vi.fn(async (path: string): Promise<OpenedWorkspace> => {
        if (path === '/slow') {
          await slow
          return { root: path, selectedBundle: 'npqs', store: slowFixture.store, workspace: slowFixture.workspace }
        }
        return { root: path, selectedBundle: 'tnsw', store: fastFixture.store, workspace: fastFixture.workspace }
      })
      const client: StudioClient = { open, create: vi.fn(() => Promise.reject(new Error('unused'))) }
      window.history.replaceState(null, '', `/?workspace=${enc('/slow')}#/b=npqs;w=${MACRO}`)
      window.history.pushState(null, '', `/?workspace=${enc('/ws')}#/b=tnsw;w=${AT_SITE}`)
      render(<App client={client} />)
      await waitForNodes(await findCanvas(), 'TASK officer_draw')

      act(() => window.history.back())
      await waitFor(() => expect(open).toHaveBeenCalledWith('/slow'))
      act(() => window.history.forward())
      await waitFor(() => expect(parseStudioUrl(window.location).workspace).toBe('/ws'))
      await act(async () => {
        releaseSlow()
        await pause(50)
      })
      const canvas = await findCanvas()
      await waitForNodes(canvas, 'TASK officer_draw')
      expect(canvas.querySelector('[aria-label="TASK review_application"]')).toBeNull()
      expect(parseStudioUrl(window.location)).toMatchObject({ workspace: '/ws' })
      expect(parseStudioUrl(window.location).entries.map((e) => e.id)).toEqual([AT_SITE])
    },
    UI,
  )
})
