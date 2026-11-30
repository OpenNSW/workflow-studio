// Two browser Backs while a save runs end on the address the browser shows after the second Back. The first Back's
// address is put back once the save holds it, so the second Back lands one entry before that, and the app goes there
// without a further history step. The address bar and the view agree throughout.
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { findCanvas, loadFixture, node, openWorkflow, renderOpenedApp, waitForNodes } from '@/test/acceptance/canvasApp'
import { openTaskButton, trail, trailPattern } from '@/test/acceptance/drilldownApp'
import { commitField, showsDirty, toolbarButton } from '@/test/acceptance/editorApp'
import { choosePanelTab, heldSaves } from '@/test/acceptance/panelApp'

/** Turns edit mode on for the view that is shown, unless it is on already. */
async function startEditing(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  const toggle = screen.getByRole('button', { name: 'Edit' })
  if (toggle.getAttribute('aria-pressed') !== 'true') await user.click(toggle)
}

const UI = 30_000
const MACRO = 'npqs_visual_sample_draw'

/** The macro, then its review task, with an unsaved edit that is being saved. */
async function savingTask() {
  const { store: inner } = await loadFixture('workspace-npqs')
  const held = heldSaves(inner)
  const { user } = await renderOpenedApp(held.store, 'npqs')
  const macro = await openWorkflow(user, MACRO)
  await waitForNodes(macro, 'TASK review_application')
  await user.click(node(macro, 'TASK review_application'))
  const macroUrl = window.location.href
  await user.click(openTaskButton())
  const canvas = await findCanvas()
  await waitForNodes(canvas, 'TASK userform')
  await startEditing(user)
  choosePanelTab('Selection')
  await commitField(user, 'Workflow name', 'Edited task flow')
  await waitFor(() => expect(showsDirty()).toBe(true))
  const taskUrl = window.location.href
  await user.click(toolbarButton('Save'))
  await waitFor(() => expect(held.calls).toHaveLength(1))
  return { ...held, user, taskUrl, macroUrl }
}

const dialog = () => screen.queryByRole('alertdialog')
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('two Backs while a save runs', () => {
  it(
    'a save that succeeds ends on the second Back’s target, with one push and no question',
    async () => {
      const { finish, taskUrl, macroUrl } = await savingTask()
      const push = vi.spyOn(window.history, 'pushState')
      act(() => window.history.back())
      await waitFor(() => expect(push).toHaveBeenCalledTimes(1))
      expect(window.location.href).toBe(taskUrl)
      act(() => window.history.back())
      await pause(100)
      expect(push).toHaveBeenCalledTimes(1)
      expect(dialog()).toBeNull()

      act(() => finish('ok'))
      await waitFor(() => expect(trail()).toMatch(trailPattern(['npqs', MACRO])))
      expect(dialog()).toBeNull()
      expect(window.location.href).toBe(macroUrl)
      expect(push).toHaveBeenCalledTimes(1)
      push.mockRestore()
    },
    UI,
  )

  it(
    'a failed save asks, and Discard ends on the second Back’s target with the bar showing it',
    async () => {
      const { user, finish, macroUrl } = await savingTask()
      act(() => window.history.back())
      await pause(50)
      act(() => window.history.back())
      await pause(50)
      act(() => finish('fail'))
      const ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Discard changes' }))
      await waitFor(() => expect(trail()).toMatch(trailPattern(['npqs', MACRO])))
      await waitFor(() => expect(window.location.href).toBe(macroUrl))
    },
    UI,
  )

  it(
    'a failed save and Keep editing leave the editor and the bar at the task',
    async () => {
      const { user, finish, taskUrl } = await savingTask()
      act(() => window.history.back())
      await pause(50)
      act(() => window.history.back())
      await pause(50)
      act(() => finish('fail'))
      const ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Keep editing' }))
      await waitFor(() => expect(dialog()).toBeNull())
      expect(window.location.href).toBe(taskUrl)
      expect(screen.getByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
      expect(showsDirty()).toBe(true)
    },
    UI,
  )
})
