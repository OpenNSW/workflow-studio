import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import { createMemoryStore, type MemoryStore } from '@/domain/memoryStore'
import type { Change, ChangeResult } from '@/domain/storage'
import {
  centreOf,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  waitForNodes,
  workflowButton,
} from '@/test/acceptance/canvasApp'
import { crumbButton, findTaskPanel, trail } from '@/test/acceptance/drilldownApp'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import { commitField, field, selectNode, showsDirty, toolbarButton } from '@/test/acceptance/editorApp'
import { spyStore } from '@/test/acceptance/spyStore'

/** Turns edit mode on for the view that is shown, unless it is on already. */
async function startEditing(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  const toggle = screen.getByRole('button', { name: 'Edit' })
  if (toggle.getAttribute('aria-pressed') !== 'true') await user.click(toggle)
}

const UI = 30_000

/** A store whose applyChange waits until `release` is called. */
function gatedStore(inner: MemoryStore) {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const { store, calls } = spyStore(inner, {
    applyChange: async (change: Change): Promise<ChangeResult> => {
      await gate
      return inner.applyChange(change)
    },
  })
  return { store, calls, release }
}

function beforeUnload(): boolean {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('App while a save runs', () => {
  it(
    'is read-only, shows Saving…, and holds navigation until the save ends',
    async () => {
      const inner = createMemoryStore(fixtureFiles('workspace-npqs'))
      const { store, calls, release } = gatedStore(inner)
      const { user } = await renderOpenedApp(store, 'npqs')
      const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
      await waitForNodes(canvas, 'START start')
      await startEditing(user)
      await commitField(user, 'Workflow name', 'Edited')

      await user.click(toolbarButton('Save'))
      await waitFor(() =>
        expect(
          within(screen.getByRole('toolbar', { name: 'Workflow editing' })).getByText('Saving…'),
        ).toBeInTheDocument(),
      )
      expect(calls).toHaveLength(1)

      const at = centreOf(node(canvas, 'START start'))
      node(canvas, 'START start').focus()
      await user.keyboard('{Alt>}{ArrowDown}{/Alt}')
      await user.keyboard('{Control>}z{/Control}')
      expect(centreOf(node(canvas, 'START start'))).toEqual(at)
      expect(toolbarButton('Undo')).toBeDisabled()

      await user.click(crumbButton('npqs'))
      expect(screen.getByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()

      await act(async () => {
        release()
        await Promise.resolve()
      })
      expect(await waitFor(() => workflowButton('npqs_visual_sample_draw'))).toBeInTheDocument()
      expect(JSON.parse(inner.files()['npqs/npqs_visual_sample_draw/workflow.json']) as { name: string }).toMatchObject(
        {
          name: 'Edited',
        },
      )
    },
    UI,
  )
})

describe('App navigation asked for during a save', () => {
  it(
    'acts once for two requests, after the save',
    async () => {
      const inner = createMemoryStore(fixtureFiles('workspace-npqs'))
      const { store, release } = gatedStore(inner)
      const { user } = await renderOpenedApp(store, 'npqs')
      const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
      await waitForNodes(canvas, 'START start')
      await startEditing(user)
      await commitField(user, 'Workflow name', 'Edited')
      await selectNode(user, canvas, 'TASK review_application')
      await user.click(toolbarButton('Save'))
      await waitFor(() =>
        expect(
          within(screen.getByRole('toolbar', { name: 'Workflow editing' })).getByText('Saving…'),
        ).toBeInTheDocument(),
      )

      node(canvas, 'TASK review_application').focus()
      await user.keyboard('{Enter}{Enter}')
      await act(async () => {
        release()
        await Promise.resolve()
      })
      await findTaskPanel()
      expect(trail().match(/review_application \(/g)).toHaveLength(1)
    },
    UI,
  )
})

describe('App leaving with unsaved edits', () => {
  it(
    'asks the browser before the page closes only while an edit is unsaved',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
      await waitForNodes(canvas, 'START start')
      expect(beforeUnload()).toBe(false)
      await startEditing(user)
      await commitField(user, 'Workflow name', 'Edited')
      await waitFor(() => expect(showsDirty()).toBe(true))
      expect(beforeUnload()).toBe(true)
      await user.click(toolbarButton('Undo'))
      await waitFor(() => expect(showsDirty()).toBe(false))
      expect(beforeUnload()).toBe(false)
    },
    UI,
  )

  it(
    'starts from the files again when a workspace is opened after edits were discarded',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
      await waitForNodes(canvas, 'START start')
      await startEditing(user)
      await commitField(user, 'Workflow name', 'Edited')
      await user.click(crumbButton('npqs'))
      const ask = await screen.findByRole('alertdialog')
      await user.click(within(ask).getByRole('button', { name: 'Discard changes' }))
      await user.click(await screen.findByRole('button', { name: 'Switch workspace' }))
      await user.click(screen.getByRole('button', { name: 'Open workspace' }))
      await user.click(await waitFor(() => workflowButton('npqs_visual_sample_draw')))
      await waitForNodes(await screen.findByRole('region', { name: 'Workflow canvas' }), 'START start')
      await startEditing(user)
      expect(field('Workflow name').value).not.toBe('Edited')
      expect(showsDirty()).toBe(false)
      expect(beforeUnload()).toBe(false)
    },
    UI,
  )
})
