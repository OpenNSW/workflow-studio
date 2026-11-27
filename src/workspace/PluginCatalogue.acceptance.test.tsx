// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), plus a workspace descriptor at
// plugins/USER_INPUT.json that overrides the built-in's title. The workspace is the real domain's openWorkspace over a
// memory store; only the StudioClient (the edge to the local API) is faked.
import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import { findEntry } from '@/domain/plugins/catalogue'
import { loadFixture, renderOpenedApp, textOf } from '@/test/acceptance/canvasApp'
import { builtinDescriptor, descriptorText } from '@/test/acceptance/pluginFixtures'

/** The list's own items (not those of a nested list). */
function itemsOf(list: HTMLElement): HTMLElement[] {
  return within(list)
    .getAllByRole('listitem')
    .filter((item) => item.parentElement?.closest('ul, ol, [role="list"]') === list)
}

function itemFor(items: HTMLElement[], taskType: string): HTMLElement {
  const word = new RegExp(`(^|[^\\w])${taskType}([^\\w]|$)`)
  const matches = items.filter((item) => word.test(textOf(item)))
  expect(matches, `plugin item for ${taskType}`).toHaveLength(1)
  return matches[0]
}

/** The row of a fields table whose first cell is `name`. */
function fieldRow(region: HTMLElement, name: string): HTMLElement {
  const rows = within(region)
    .getAllByRole('row')
    .filter((row) => (row.querySelector('th, td')?.textContent ?? '').trim() === name)
  expect(rows, `field row ${name}`).toHaveLength(1)
  return rows[0]
}

describe('AT-9: catalogue view', () => {
  it('AT-9: 10 plugins; USER_INPUT overrides the built-in; use counts; selecting AUTH_API_CALL shows its required fields and mode', async () => {
    const { store, workspace } = await loadFixture('workspace-npqs', (files) => {
      files['plugins/USER_INPUT.json'] = descriptorText({
        ...builtinDescriptor('USER_INPUT'),
        title: 'User input (NPQS)',
      })
    })
    expect(workspace.plugins.problems).toEqual([])
    const authTitle = findEntry(workspace.plugins, 'AUTH_API_CALL')!.descriptor.title

    const { user } = await renderOpenedApp(store, 'npqs')
    await user.click(screen.getByRole('tab', { name: 'Plugins' }))

    const list = await screen.findByRole('list', { name: 'Plugins' })
    const items = itemsOf(list)
    expect(items).toHaveLength(10)

    const userInput = itemFor(items, 'USER_INPUT')
    expect(userInput).toHaveTextContent('User input (NPQS)')
    expect(userInput).toHaveTextContent(/overrides built-in/i)
    expect(userInput).toHaveTextContent('plugins/USER_INPUT.json')
    expect(textOf(userInput)).toMatch(/(^|\D)1 step templates?\b/)

    const auth = itemFor(items, 'AUTH_API_CALL')
    expect(auth).toHaveTextContent(authTitle)
    expect(auth).toHaveTextContent(/built-in/i)
    expect(auth).not.toHaveTextContent(/overrides built-in/i)
    expect(textOf(auth)).toMatch(/(^|\D)1 step templates?\b/)

    // A plugin no step uses shows zero.
    expect(textOf(itemFor(items, 'PAYMENT'))).toMatch(/(^|\D)0 step templates?\b/)

    const select = within(auth).getByRole('button', { pressed: false })
    await user.click(select)
    expect(select).toHaveAttribute('aria-pressed', 'true')

    const details = screen.getByRole('region', { name: `${authTitle} details` })
    expect(textOf(details)).toMatch(/\bsync\b/)
    for (const name of ['service_id', 'path']) {
      const row = fieldRow(details, name)
      expect(textOf(row), name).toMatch(/\brequired\b/i)
      expect(textOf(row), name).not.toMatch(/required when/i)
    }
    const method = fieldRow(details, 'method')
    expect(textOf(method)).not.toMatch(/\brequired\b/i)
  })
})
