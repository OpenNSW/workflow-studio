// Acceptance tests for #21b F16 and F16b: the Plugins tab as master–detail, its 3-column fields table, "Reload plugins"
// with the time it loaded, and task types without a descriptor in a callout whose step ids open #6's template screen.
// Fixtures: test/fixtures/acceptance/workspace-npqs and workspace-trade-split (see SOURCES.md in each; the trade split
// step trade-prepare-split-items--transform has task_type HSCODE_SPLIT_BUILDER, which has no descriptor), opened through
// the app over a memory store; only the StudioClient is faked.
import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { findEntry } from '@/domain/plugins/catalogue'
import { loadFixture, renderOpenedApp, textOf } from '@/test/acceptance/canvasApp'

const UI = 30_000
const STEP = 'trade-prepare-split-items--transform'

describe('F16: the Plugins tab', () => {
  it(
    'F16: "Reload plugins" with "Loaded at"; a prompt until a plugin is picked; then a fields table with 3 column headers',
    async () => {
      const { store, workspace } = await loadFixture('workspace-npqs')
      const authTitle = findEntry(workspace.plugins, 'AUTH_API_CALL')!.descriptor.title
      const { user } = await renderOpenedApp(store, 'npqs')
      await user.click(screen.getByRole('tab', { name: 'Plugins' }))

      expect(await screen.findByRole('button', { name: 'Reload plugins' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Reload descriptors' })).toBeNull()
      expect(textOf(document.body)).toMatch(/Loaded at \d{1,2}:\d{2}\b/)
      expect(screen.getByText('Choose a plugin to see its fields.')).toBeInTheDocument()

      const list = screen.getByRole('list', { name: 'Plugins' })
      const auth = within(list)
        .getAllByRole('listitem')
        .find((li) => textOf(li).includes('AUTH_API_CALL'))!
      await user.click(within(auth).getByRole('button', { pressed: false }))
      const details = screen.getByRole('region', { name: `${authTitle} details` })
      expect(screen.queryByText('Choose a plugin to see its fields.')).toBeNull()

      const table = within(details).getByRole('table')
      const headers = within(table).getAllByRole('columnheader')
      expect(headers.map((h) => textOf(h))).toEqual(['Field', 'Type', 'Details'])
      // Each field's name is the row header.
      const rowHeaders = within(table)
        .getAllByRole('rowheader')
        .map((h) => textOf(h))
      expect(rowHeaders).toEqual(expect.arrayContaining(['service_id', 'path', 'method']))
    },
    UI,
  )

  it(
    'F16: a task type without a descriptor is listed inside a callout',
    async () => {
      const { store } = await loadFixture('workspace-trade-split')
      const { user } = await renderOpenedApp(store, 'tnsw')
      await user.click(screen.getByRole('tab', { name: 'Plugins' }))
      const listed = await screen.findByRole('list', { name: 'Task types without a descriptor' })
      expect(textOf(listed)).toContain('HSCODE_SPLIT_BUILDER')
      expect(textOf(listed)).toContain(STEP)
      expect(listed.closest('.rt-CalloutRoot'), 'the list sits in a Callout').not.toBeNull()
    },
    UI,
  )
})

describe('F16b: a step id in the "no descriptor" callout opens its template', () => {
  it(
    'F16b: clicking the step id opens #6’s template screen for that step',
    async () => {
      const { store } = await loadFixture('workspace-trade-split')
      const { user } = await renderOpenedApp(store, 'tnsw')
      await user.click(screen.getByRole('tab', { name: 'Plugins' }))
      const listed = await screen.findByRole('list', { name: 'Task types without a descriptor' })
      const opens = [
        ...within(listed).queryAllByRole('link', { name: STEP }),
        ...within(listed).queryAllByRole('button', { name: STEP }),
      ]
      expect(opens, `one link for ${STEP}`).toHaveLength(1)
      await user.click(opens[0])
      expect(await screen.findByRole('form', { name: `Step template ${STEP}` }, { timeout: 3000 })).toBeInTheDocument()
      await waitFor(() => expect(screen.queryByRole('tab', { name: 'Plugins' })).toBeNull())
    },
    UI,
  )
})
