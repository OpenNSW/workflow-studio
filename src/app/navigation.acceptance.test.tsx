// Acceptance tests for #21a, ui layer: navigation state in the URL. Refresh restores the view stack, task view and
// selection (AT-1); browser Back goes through the unsaved-changes guard and never undoes an edit (AT-2); Back during a
// save holds the URL and asks again once the save ends (design: the `urlHeld` flag).
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), opened through the app over a memory store;
// only the StudioClient is faked. A reload is an unmount and a fresh App over the same `window.location`.
import { describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import type { MemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { parseStudioUrl } from '@/app/studioUrl'
import {
  centreOf,
  findCanvas,
  inspector,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  ROOT,
  waitForNodes,
  textOf,
  type User,
  workflowButton,
} from '@/test/acceptance/canvasApp'
import { crumbButton, openReviewTask, trail, trailPattern } from '@/test/acceptance/drilldownApp'
import { commitField, showsDirty, toolbarButton } from '@/test/acceptance/editorApp'
import { spyStore } from '@/test/acceptance/spyStore'
import { turnOnEdit } from '@/test/acceptance/editMode'
import { findPanelTab, heldSaves, isSelectedTab, panelTab } from '@/test/acceptance/panelApp'

const UI = 30_000
const MACRO = 'npqs_visual_sample_draw'
const TASK_TRAIL = ['npqs', MACRO, 'review_application (npqs-visual-sample-draw--review)']
const altArrow = (key: 'ArrowRight' | 'ArrowDown') => `{Alt>}{${key}}{/Alt}`
const dialog = () => screen.queryByRole('alertdialog')

/** Unmounts the app and renders a fresh one, as a page reload with the same URL does. */
async function reload(store: MemoryStore): Promise<{ user: User; client: StudioClient }> {
  cleanup()
  const workspace = await openWorkspace(store)
  const opened: OpenedWorkspace = { root: ROOT, selectedBundle: 'npqs', store, workspace }
  const client: StudioClient = {
    open: vi.fn(() => Promise.resolve(opened)),
    create: vi.fn(() => Promise.reject(new Error('create is not part of these tests'))),
  }
  const user = userEvent.setup()
  render(<App client={client} />)
  return { user, client }
}

describe('AT-1: refresh keeps your place', () => {
  it(
    'AT-1: after a reload with the same URL the stack, the task view and the selected node are shown again',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { canvas } = await openReviewTask(user)
      await user.click(node(canvas, 'TASK userform'))
      await waitFor(() => expect(textOf(inspector())).toContain('npqs-visual-sample-draw--officer-review'))
      const url = window.location.href
      const state = parseStudioUrl(window.location)
      expect(state.workspace).toBe(ROOT)
      expect(state.entries.map((e) => [e.screen, e.id])).toEqual([
        ['workflow', MACRO],
        ['task', 'npqs-visual-sample-draw--review'],
      ])
      expect(state.entries[0].selection).toEqual({ element: 'node', index: 1, id: 'review_application' })
      expect(state.entries[1].selection).toEqual({ element: 'node', index: 1, id: 'userform' })

      const { client } = await reload(store)
      await waitFor(() => expect(client.open).toHaveBeenCalledWith(ROOT))
      const restored = await findCanvas()
      await waitForNodes(restored, 'TASK userform')
      expect(trail()).toMatch(trailPattern(TASK_TRAIL))
      await waitFor(() => expect(textOf(inspector())).toContain('npqs-visual-sample-draw--officer-review'))
      expect(textOf(inspector())).toContain('userform')
      expect(node(restored, 'TASK userform')).toHaveClass('selected')
      expect(isSelectedTab(panelTab('Selection'))).toBe(true)
      expect(await findPanelTab('Task')).toBeInTheDocument()
      expect(window.location.href).toBe(url)
    },
    UI,
  )

  it(
    'AT-1: the macro view below keeps its own selection after the reload',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await openReviewTask(user)
      await reload(store)
      const restored = await findCanvas()
      await waitForNodes(restored, 'TASK userform')
      await user.click(crumbButton(MACRO))
      const macro = await findCanvas()
      await waitForNodes(macro, 'TASK review_application')
      await waitFor(() => expect(textOf(inspector())).toContain('npqs-visual-sample-draw--review'))
      expect(node(macro, 'TASK review_application')).toHaveClass('selected')
    },
    UI,
  )
})

describe('AT-2: Back navigates, it doesn’t undo', () => {
  it(
    'AT-2: Back with an unsaved edit asks; Keep editing leaves the URL and view; Discard goes back',
    async () => {
      const { files, store: inner } = await loadFixture('workspace-npqs')
      const { store, calls } = spyStore(inner)
      const { user } = await renderOpenedApp(store, 'npqs')
      const macroCanvas = await openWorkflow(user, MACRO)
      await waitForNodes(macroCanvas, 'TASK review_application')
      await user.click(node(macroCanvas, 'TASK review_application'))
      await waitFor(() => expect(textOf(inspector())).toContain('npqs-visual-sample-draw--review'))
      const macroUrl = window.location.href
      await user.click(within(inspector()).getByRole('button', { name: /^Open task\b/ }))
      const canvas = await findCanvas()
      await waitForNodes(canvas, 'TASK userform')
      await user.click(node(canvas, 'TASK userform'))
      await waitFor(() => expect(textOf(inspector())).toContain('npqs-visual-sample-draw--officer-review'))

      turnOnEdit()
      const before = centreOf(node(canvas, 'TASK userform'))
      node(canvas, 'TASK userform').focus()
      await user.keyboard(altArrow('ArrowRight'))
      await waitFor(() => expect(showsDirty()).toBe(true))
      const moved = centreOf(node(canvas, 'TASK userform'))
      expect(moved).toEqual({ x: before.x + 10, y: before.y })
      const taskUrl = window.location.href
      expect(taskUrl).not.toBe(macroUrl)

      act(() => window.history.back())
      let ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Keep editing' }))
      await waitFor(() => expect(dialog()).toBeNull())
      expect(window.location.href).toBe(taskUrl)
      expect(trail()).toMatch(trailPattern(TASK_TRAIL))
      expect(showsDirty()).toBe(true)
      expect(centreOf(node(await findCanvas(), 'TASK userform'))).toEqual(moved)

      act(() => window.history.back())
      ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Discard changes' }))
      await waitFor(() => expect(trail()).toMatch(trailPattern(['npqs', MACRO])))
      const back = await findCanvas()
      await waitForNodes(back, 'TASK review_application')
      await waitFor(() => expect(window.location.href).toBe(macroUrl))
      expect(textOf(inspector())).toContain('npqs-visual-sample-draw--review')
      expect(calls).toHaveLength(0)
      expect(store.files()).toEqual(files)
    },
    UI,
  )

  it(
    'AT-2: Back with nothing unsaved goes back without asking, and Forward returns to the view',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await openReviewTask(user)
      const taskUrl = window.location.href

      act(() => window.history.back())
      await waitFor(() => expect(trail()).toMatch(trailPattern(['npqs', MACRO])))
      expect(dialog()).toBeNull()

      act(() => window.history.forward())
      await waitFor(() => expect(trail()).toMatch(trailPattern(TASK_TRAIL)))
      expect(window.location.href).toBe(taskUrl)
    },
    UI,
  )
})

describe('Design: Back during a save', () => {
  async function savingMacro() {
    const { files, store: inner } = await loadFixture('workspace-npqs')
    const held = heldSaves(inner)
    const { user } = await renderOpenedApp(held.store, 'npqs')
    const workspaceUrl = window.location.href
    const canvas = await openWorkflow(user, MACRO)
    await waitForNodes(canvas, 'START start')
    await commitField(user, 'Workflow name', 'Edited flow')
    await waitFor(() => expect(showsDirty()).toBe(true))
    const macroUrl = window.location.href
    expect(macroUrl).not.toBe(workspaceUrl)
    await user.click(toolbarButton('Save'))
    await waitFor(() => expect(held.calls).toHaveLength(1))
    return { ...held, user, files, macroUrl, workspaceUrl }
  }

  it(
    'Back while saving holds the URL at the editor; when the save fails it asks, and Discard reaches the target',
    async () => {
      const { user, finish, macroUrl } = await savingMacro()
      const push = vi.spyOn(window.history, 'pushState')

      act(() => window.history.back())
      await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
      expect(window.location.href).toBe(macroUrl)
      expect(dialog()).toBeNull()
      expect(screen.getByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()

      act(() => finish('fail'))
      const ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      expect(push).toHaveBeenCalledTimes(1)
      expect(window.location.href).toBe(macroUrl)
      await user.click(within(ask).getByRole('button', { name: 'Discard changes' }))
      await waitFor(() => expect(workflowButton(MACRO)).toBeInTheDocument())
      expect(screen.queryByRole('region', { name: 'Workflow canvas' })).toBeNull()
      await waitFor(() => expect(parseStudioUrl(window.location).entries).toEqual([]))
      expect(push).toHaveBeenCalledTimes(1)
      push.mockRestore()
    },
    UI,
  )

  it(
    'Back while saving, then a failed save and Keep editing: the editor and its URL stay',
    async () => {
      const { user, finish, macroUrl } = await savingMacro()
      act(() => window.history.back())
      await waitFor(() => expect(window.location.href).toBe(macroUrl))
      act(() => finish('fail'))
      const ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Keep editing' }))
      await waitFor(() => expect(dialog()).toBeNull())
      expect(window.location.href).toBe(macroUrl)
      expect(screen.getByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
      expect(showsDirty()).toBe(true)
    },
    UI,
  )

  it(
    'Back while saving, then a save that succeeds: the app goes back without asking, and the save is written',
    async () => {
      const { finish, calls, store } = await savingMacro()
      act(() => window.history.back())
      await waitFor(() => expect(dialog()).toBeNull())
      act(() => finish('ok'))
      await waitFor(() => expect(workflowButton(MACRO)).toBeInTheDocument())
      expect(dialog()).toBeNull()
      await waitFor(() => expect(parseStudioUrl(window.location).entries).toEqual([]))
      expect(calls).toHaveLength(1)
      expect(store.files()['npqs/npqs_visual_sample_draw/workflow.json']).toContain('Edited flow')
    },
    UI,
  )

  it(
    'two Backs while saving push the URL back once and ask nothing until the save ends',
    async () => {
      const { finish } = await savingMacro()
      const push = vi.spyOn(window.history, 'pushState')
      act(() => window.history.back())
      await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
      act(() => window.history.back())
      await new Promise((resolve) => setTimeout(resolve, 100))
      expect(push).toHaveBeenCalledTimes(1)
      expect(dialog()).toBeNull()
      expect(screen.getByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
      push.mockRestore()
      act(() => finish('fail'))
    },
    UI,
  )
})
