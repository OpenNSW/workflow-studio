// Acceptance tests for #21b's workspace-screen findings: F5 (problem badges on each bundle), F12 (rows show
// names and are one button), F13 (list state survives a trip to a workflow), F17 (plain load and open errors), F27 (tab
// order), F28 (recent workspaces) and F29 (an empty bundle offers "New workflow").
// Fixtures: test/fixtures/acceptance/workspace-npqs (bundle npqs) and workspace-npqs-apply (bundle tnsw), see SOURCES.md
// in each, loaded into one memory store; some cases truncate tnsw's workflow.json so it fails to load, or add an empty
// bundle cda (cda/manifest.json = {"artifacts": []}). Only the StudioClient is faked; `window.scrollTo`, which jsdom
// lacks, is stubbed.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import type { StudioClient } from '@/client/studioClient'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { findCanvas, loadFixture, renderOpenedApp, ROOT, textOf, workflowButton } from '@/test/acceptance/canvasApp'
import { crumbButton, findTaskPanel } from '@/test/acceptance/drilldownApp'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'
import { turnOnEdit } from '@/test/acceptance/editMode'

const UI = 30_000
const BROKEN = 'tnsw/npqs/1-apply/workflow.json'
const BROKEN_ID = 'npqs-apply-phyto-cert'
const MACRO = 'npqs_visual_sample_draw'
const MACRO_NAME = 'NPQS Draw Sample (Visual Inspection)'
const TASK_WF = 'npqs-visual-sample-draw--review-workflow'
const TEMPLATE = 'npqs-visual-sample-draw--review'
const APOS = "[’']"

function workspaceFiles({ breakIt = false, cda = false } = {}): Record<string, string> {
  const files = { ...fixtureFiles('workspace-npqs'), ...fixtureFiles('workspace-npqs-apply') }
  if (breakIt) files[BROKEN] = files[BROKEN].split('\n').slice(0, 8).join('\n')
  if (cda) files['cda/manifest.json'] = '{"artifacts": []}\n'
  return files
}

const bundleSection = (name: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-bundle="${name}"]`)
  expect(el, `bundle section ${name}`).not.toBeNull()
  return el!
}

const summaryOf = (bundle: HTMLElement): HTMLElement => bundle

/** Whether the bundle is the one shown beside the rail. */
const isOpen = (bundle: HTMLElement): boolean => bundle.getAttribute('aria-current') === 'true'

const bundlePanel = (name: string): HTMLElement => document.querySelector<HTMLElement>(`[data-bundle-panel="${name}"]`)!

/** The bundle-list row for the artifact at a path ending in `suffix`. */
function rowAt(suffix: string): HTMLElement {
  const rows = [...document.querySelectorAll<HTMLElement>('[data-artifact-path]')].filter((el) =>
    (el.getAttribute('data-artifact-path') ?? '').endsWith(suffix),
  )
  expect(rows, `row for ${suffix}`).toHaveLength(1)
  return rows[0]
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('F5: problem counts on each bundle', () => {
  it(
    'F5: a broken workflow in a bundle shows "1 can’t load" in its summary',
    async () => {
      await renderOpenedApp(createMemoryStore(workspaceFiles({ breakIt: true })), 'npqs')
      expect(textOf(summaryOf(bundleSection('tnsw')))).toMatch(new RegExp(`\\b1 can${APOS}t load\\b`))
      expect(textOf(summaryOf(bundleSection('npqs')))).not.toMatch(/can.t load/)
    },
    UI,
  )

  it(
    'F5: without errors, the bundle that isn’t selected starts closed and has no problem badge',
    async () => {
      await renderOpenedApp(createMemoryStore(workspaceFiles()), 'npqs')
      const tnsw = bundleSection('tnsw')
      expect(isOpen(tnsw)).toBe(false)
      expect(textOf(summaryOf(tnsw))).not.toMatch(/can.t load|warning/)
    },
    UI,
  )
})

describe('F12: rows show names and are one button', () => {
  it(
    'F12: the macro row’s button holds the name, then the id, and a Macro badge; each row has one button',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      await renderOpenedApp(store, 'npqs')
      const macro = workflowButton(MACRO)
      const text = textOf(macro)
      expect(text).toContain(MACRO_NAME)
      expect(text).toContain(MACRO)
      expect(text.indexOf(MACRO_NAME)).toBeLessThan(
        text.indexOf(`${MACRO} `) === -1 ? text.lastIndexOf(MACRO) : text.indexOf(`${MACRO} `),
      )
      expect(text).toMatch(/\bMacro\b/)
      const item = macro.closest('li')!
      expect(within(item).getAllByRole('button')).toEqual([macro])
      expect(textOf(item)).toContain('npqs/npqs_visual_sample_draw/workflow.json')
    },
    UI,
  )

  it(
    'F12: a task workflow row has a Task badge',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      await renderOpenedApp(store, 'npqs')
      const task = workflowButton(TASK_WF)
      expect(textOf(task)).toMatch(/\bTask\b/)
      expect(textOf(task)).toContain('NPQS Draw Sample (Visual Inspection) — Officer Review')
      expect(within(task.closest('li')!).getAllByRole('button')).toEqual([task])
    },
    UI,
  )

  it(
    'F12: a task_template row is a button that opens the task view',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await user.click(screen.getByRole('tab', { name: /^Task templates/ }))
      const rows = screen
        .queryAllByRole('button')
        .filter((b) => b.dataset.artifactKind === 'task_template' && b.dataset.artifactId === TEMPLATE)
      expect(rows).toHaveLength(1)
      await user.click(rows[0])
      expect(await findTaskPanel()).toBeInTheDocument()
      await findCanvas()
    },
    UI,
  )
})

describe('F13: the list state survives a trip to a workflow', () => {
  it(
    'F13: an opened bundle, the Plugins tab and the scroll position are restored after coming back',
    async () => {
      const scrollTo = vi.fn()
      vi.stubGlobal('scrollTo', scrollTo)
      window.scrollTo = scrollTo as typeof window.scrollTo
      const { user } = await renderOpenedApp(createMemoryStore(workspaceFiles({ breakIt: true, cda: true })), 'npqs')

      const cda = bundleSection('cda')
      expect(isOpen(cda)).toBe(false)
      await user.click(summaryOf(cda))
      await waitFor(() => expect(isOpen(bundleSection('cda'))).toBe(true))
      await user.click(screen.getByRole('tab', { name: 'Plugins' }))
      expect(screen.getByRole('tab', { name: 'Plugins' })).toHaveAttribute('aria-selected', 'true')
      Object.defineProperty(window, 'scrollY', { value: 640, configurable: true })

      // The problem summary opens the broken workflow while Plugins is shown.
      await user.click(screen.getByRole('button', { name: /^\d+ problems?$/ }))
      const problems = await screen.findByRole('region', { name: 'Problems in this workspace' })
      await user.click(within(problems).getByRole('button', { name: new RegExp(`\\(workflow ${BROKEN_ID}\\)$`) }))
      await screen.findByRole('alert')
      expect(screen.queryByRole('tab', { name: 'Plugins' })).toBeNull()
      scrollTo.mockClear()
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })

      await user.click(crumbButton('tnsw'))
      await waitFor(() => expect(screen.getByRole('tab', { name: 'Plugins' })).toHaveAttribute('aria-selected', 'true'))
      expect(isOpen(bundleSection('cda'))).toBe(true)
      await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 640))
      Reflect.deleteProperty(window, 'scrollY')
    },
    UI,
  )
})

describe('F17: load and open errors in plain words', () => {
  it(
    'F17: a broken row shows one sentence; the raw message is under Details',
    async () => {
      const store = createMemoryStore(workspaceFiles({ breakIt: true }))
      const workspace = await openWorkspace(store)
      const broken = findArtifact(workspace, { bundle: 'tnsw', kind: 'workflow', id: BROKEN_ID })!
      const raw = broken.loadError!.message
      expect(raw).not.toBe('')

      const { user } = await renderOpenedApp(store, 'npqs')
      await user.click(bundleSection('tnsw'))
      const row = rowAt('npqs/1-apply/workflow.json')
      const sentence = new RegExp(`This file isn${APOS}t valid JSON: [^.]+ \\(line \\d+, column \\d+\\)\\.`)
      expect(textOf(row)).toMatch(sentence)
      const details = [...row.querySelectorAll('details')].filter(
        (d) => textOf(d.querySelector('summary') ?? d) === 'Details',
      )
      expect(details, 'one Details disclosure in the row').toHaveLength(1)
      expect(details[0].open).toBe(false)
      expect(textOf(details[0])).toContain(raw)
      expect(textOf(details[0])).not.toMatch(sentence)
      // The raw text appears only under Details.
      const outside = row.cloneNode(true) as HTMLElement
      outside.querySelectorAll('details').forEach((d) => d.remove())
      expect(textOf(outside)).not.toContain(raw)
    },
    UI,
  )

  it('F17: opening /nope says there is no folder there, with the raw error under Details', async () => {
    const client: StudioClient = {
      open: vi.fn(() => Promise.reject(new StudioError('not_found', 'stat /nope: no such file or directory', '/nope'))),
      create: vi.fn(() => Promise.reject(new Error('create is not part of these tests'))),
    }
    const user = userEvent.setup()
    render(<App client={client} initialPath="/nope" />)
    await user.click(screen.getByRole('button', { name: 'Open workspace' }))
    const alert = await screen.findByRole('alert')
    expect(textOf(alert)).toMatch(
      new RegExp(`There${APOS}s no folder at /nope\\. Check the path, or create a new workspace\\.`),
    )
    const details = alert.querySelector('details')
    expect(details, 'Details in the alert').not.toBeNull()
    expect(textOf(details!.querySelector('summary')!)).toBe('Details')
    expect(textOf(details!)).toContain('stat /nope: no such file or directory')
  })
})

describe('F27: tab order on the workspace screen', () => {
  it(
    'F27: Tab from the Artifacts tab lands on the first bundle’s summary',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const first = document.querySelector<HTMLElement>('[data-bundle]')
      expect(first, 'the first bundle summary').not.toBeNull()
      screen.getByRole('tab', { name: 'Artifacts' }).focus()
      await user.tab()
      expect(document.activeElement).toBe(first)
    },
    UI,
  )
})

describe('F28: recent workspaces on the open screen', () => {
  it(
    'F28: after an open and "Switch workspace", the root is listed under "Recent workspaces" and reopens on click',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user, client } = await renderOpenedApp(store, 'npqs')
      await user.click(screen.getByRole('button', { name: 'Switch workspace' }))

      const recent = await screen.findByRole('region', { name: 'Recent workspaces' })
      const buttons = within(recent).getAllByRole('button')
      expect(buttons).toHaveLength(1)
      expect(buttons[0]).toHaveTextContent(ROOT)
      expect(
        screen.getByText('The folder that holds your bundles, one folder per bundle with its manifest.json.'),
      ).toBeInTheDocument()
      // The list sits above the path field.
      const pathField = screen.getByLabelText('Directory')
      expect(recent.compareDocumentPosition(pathField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

      expect(client.open).toHaveBeenCalledTimes(1)
      await user.click(buttons[0])
      await waitFor(() => expect(client.open).toHaveBeenCalledTimes(2))
      expect(client.open).toHaveBeenLastCalledWith(ROOT)
      await waitFor(() => expect(workflowButton(MACRO)).toBeInTheDocument())
    },
    UI,
  )
})

describe('F29: an empty bundle offers "New workflow"', () => {
  it(
    'F29: an empty bundle explains itself and its "New workflow" opens the dialog with that bundle selected',
    async () => {
      const { user } = await renderOpenedApp(createMemoryStore(workspaceFiles({ cda: true })), 'npqs')
      const cda = bundleSection('cda')
      await user.click(summaryOf(cda))
      await waitFor(() => expect(isOpen(bundleSection('cda'))).toBe(true))
      expect(textOf(bundlePanel('cda'))).toContain('This bundle has no artifacts yet.')
      expect(textOf(bundlePanel('cda'))).toContain('A workflow is the series of tasks a consignment goes through.')
      turnOnEdit()
      await user.click(await within(bundlePanel('cda')).findByRole('button', { name: 'New workflow' }))
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByLabelText<HTMLSelectElement>('Bundle').value).toBe('cda')
    },
    UI,
  )
})
