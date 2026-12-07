// Acceptance tests for #21a's Decision "finding a macro must be easy": on the workspace screen, macro workflows come first
// and open, grouped by process folder; "Task workflows" is collapsed; a filter finds workflows by id, name and folder; the
// list keeps its state across a trip to a workflow and back.
// Fixture: test/fixtures/acceptance/workspace-tnsw-workflows (see SOURCES.md there): the real tnsw bundle's 112 workflows
// and 92 task templates. Only the StudioClient is faked.
import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { buildReferenceIndex } from '@/domain/references'
import {
  filterWorkflows,
  groupWorkflows,
  macroFolders,
  processFolder,
  type WorkflowRow,
} from '@/workspace/workflowGroups'
import {
  findCanvas,
  loadFixture,
  renderOpenedApp,
  textOf,
  waitForNodes,
  workflowButton,
} from '@/test/acceptance/canvasApp'
import { crumbButton } from '@/test/acceptance/drilldownApp'

const UI = 30_000
const FOLDERS: [string, number][] = [
  ['customs', 6],
  ['npqs', 5],
  ['cda', 3],
  ['slpa', 3],
  ['trade', 1],
  ['fcau', 1],
  ['sltb', 1],
]

async function rowsOf(): Promise<{ macro: WorkflowRow[]; task: WorkflowRow[]; all: WorkflowRow[] }> {
  const { workspace } = await loadFixture('workspace-tnsw-workflows')
  const workflows = workspace.bundles[0].artifacts.filter((a) => a.ref.kind === 'workflow')
  const groups = groupWorkflows(workflows, buildReferenceIndex(workspace))
  const macro = groups.find((g) => g.key === 'macro')?.rows ?? []
  const task = groups.find((g) => g.key === 'task')?.rows ?? []
  return { macro, task, all: groups.flatMap((g) => g.rows) }
}

const idsOf = (rows: readonly WorkflowRow[]): string[] => rows.map((r) => r.artifact.ref.id)

function heading(title: 'Macro workflows' | 'Task workflows' | 'Other workflows'): HTMLElement | null {
  return screen.queryByRole('heading', { level: 4, name: new RegExp(`^${title}\\s*\\(?\\d+\\)?$`) })
}

const showTasks = (): HTMLElement => screen.getByRole('button', { name: 'Show task workflows' })
const filterBox = (): HTMLInputElement =>
  screen.getByRole<HTMLInputElement>('textbox', { name: 'Search the workspace' })
const rowButton = (id: string): HTMLElement | null =>
  screen.queryAllByRole('button').find((b) => b.dataset.artifactKind === 'workflow' && b.dataset.artifactId === id) ??
  null

describe('Decision (unit): process folders and the filter', () => {
  it('processFolder is the first segment of the manifest path, or empty at the bundle root', async () => {
    const { macro } = await rowsOf()
    const customs = macro.find((r) => r.artifact.ref.id === 'customs-workflow')!.artifact
    expect(processFolder(customs)).toBe('customs')
    const cda = macro.find((r) => r.artifact.ref.id === 'cda-kernel-asycuda-approval')!.artifact
    expect(processFolder(cda)).toBe('cda')
    expect(processFolder({ ...customs, rowPath: 'loose_workflow.json' })).toBe('')
  })

  it('macroFolders orders folders by row count, ties by first appearance in the manifest', async () => {
    const { macro } = await rowsOf()
    expect(macro).toHaveLength(20)
    const folders = macroFolders(macro)
    expect(folders.map((f) => [f.folder, f.rows.length])).toEqual(FOLDERS)
    expect(idsOf(folders[0].rows)).toEqual(idsOf(macro.filter((r) => r.artifact.rowPath.startsWith('customs/'))))
  })

  it('filterWorkflows keeps rows whose id, name or folder holds every word, case-insensitively', async () => {
    const { all } = await rowsOf()
    const phyto = idsOf(filterWorkflows(all, 'PHYTO'))
    expect(phyto).toContain('npqs-export-phytosanitary-reg')
    expect(phyto).toContain('npqs-apply-phyto-cert')
    expect(phyto).not.toContain('customs-workflow')
    expect(phyto).not.toContain('trade-export')

    const byFolder = filterWorkflows(all, 'sltb')
    expect(byFolder.length).toBe(all.filter((r) => r.artifact.rowPath.startsWith('sltb/')).length)
    const two = filterWorkflows(all, 'customs cdn')
    expect(two.length).toBeGreaterThan(0)
    expect(two.length).toBeLessThan(all.filter((r) => r.artifact.rowPath.startsWith('customs/')).length)
    expect(filterWorkflows(all, '   ')).toEqual(all)
    expect(filterWorkflows(all, 'no such workflow anywhere')).toEqual([])
  })
})

describe('Decision: macro workflows first on the workspace screen', () => {
  it(
    'Decision: tnsw lists 20 macro workflows by folder (customs 6 … sltb 1), and the 92 task workflows collapsed',
    async () => {
      const { store } = await loadFixture('workspace-tnsw-workflows')
      await renderOpenedApp(store, 'tnsw')

      const macroHeading = heading('Macro workflows')
      expect(macroHeading).not.toBeNull()
      expect(textOf(macroHeading!)).toMatch(/20\)?$/)
      const groups = screen.getAllByRole('group', { name: /^Folder / })
      expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(FOLDERS.map(([f]) => `Folder ${f}`))
      groups.forEach((g, i) => expect(textOf(g)).toContain(`${FOLDERS[i][0]} (${FOLDERS[i][1]})`))
      expect(groups[0]).toContainElement(rowButton('customs-workflow'))
      expect(rowButton('customs-workflow')).toBeVisible()
      expect(groups[1]).toContainElement(rowButton('npqs-export-phytosanitary-reg'))
      expect(rowButton('npqs-export-phytosanitary-reg')).toBeVisible()
      for (const g of groups) expect(g.closest('li, h1, h2, h3, h4, h5, h6')).toBeNull()

      const taskHeading = heading('Task workflows')
      expect(taskHeading).not.toBeNull()
      expect(textOf(taskHeading!)).toMatch(/92\)?$/)
      expect(macroHeading!.compareDocumentPosition(taskHeading!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(showTasks()).toHaveAttribute('aria-expanded', 'false')
      expect(showTasks()).toHaveAttribute('data-workflow-group', 'task')
      expect(rowButton('npqs-apply-phyto-cert')).toBeNull()
      expect(screen.getAllByText('npqs-apply-phyto-cert').some((el) => el.closest('[hidden]') !== null)).toBe(true)
      expect(heading('Other workflows')).toBeNull()
    },
    UI,
  )

  it(
    'Decision: "Show task workflows" opens the group',
    async () => {
      const { store } = await loadFixture('workspace-tnsw-workflows')
      const { user } = await renderOpenedApp(store, 'tnsw')
      await user.click(showTasks())
      expect(showTasks()).toHaveAttribute('aria-expanded', 'true')
      expect(rowButton('npqs-apply-phyto-cert')).toBeVisible()
    },
    UI,
  )

  it(
    'Decision: "phyto" in the filter keeps the matching workflows and opens every group with a match',
    async () => {
      const { store } = await loadFixture('workspace-tnsw-workflows')
      const { user } = await renderOpenedApp(store, 'tnsw')
      await user.type(filterBox(), 'phyto')
      await waitFor(() => expect(rowButton('customs-workflow')).toBeNull())
      expect(rowButton('npqs-export-phytosanitary-reg')).toBeVisible()
      expect(rowButton('trade-export')).toBeNull()
      expect(rowButton('npqs-apply-phyto-cert')).toBeVisible()
      expect(textOf(rowButton('npqs-apply-phyto-cert')!)).toMatch(/\bTask\b/)

      await user.clear(filterBox())
      await waitFor(() => expect(rowButton('customs-workflow')).toBeVisible())
    },
    UI,
  )

  it(
    'Decision: the open task group is kept after opening a workflow and coming back',
    async () => {
      const { store } = await loadFixture('workspace-tnsw-workflows')
      const { user } = await renderOpenedApp(store, 'tnsw')
      await user.click(showTasks())
      await user.click(rowButton('trade-cha-selection-flow')!)
      await findCanvas()
      await user.click(crumbButton('tnsw'))
      await waitFor(() => expect(showTasks()).toHaveAttribute('aria-expanded', 'true'))
      expect(rowButton('trade-cha-selection-flow')).toBeVisible()
    },
    UI,
  )

  it(
    'Decision: the filter text is kept after opening a workflow and coming back',
    async () => {
      const { store } = await loadFixture('workspace-tnsw-workflows')
      const { user } = await renderOpenedApp(store, 'tnsw')
      await user.type(filterBox(), 'trade')
      await user.click(await waitFor(() => workflowButton('trade-export')))
      const canvas = await findCanvas()
      await waitForNodes(canvas, 'START start')
      await user.click(crumbButton('tnsw'))
      await waitFor(() => expect(filterBox().value).toBe('trade'))
      expect(rowButton('customs-workflow')).toBeNull()
      expect(rowButton('trade-export')).toBeVisible()
    },
    UI,
  )
})
