// The overview a large workflow opens as, through the app: the 80-node NPQS macro opens within the view budget, a small
// workflow opens fully expanded, a viewer's stored choice wins over the overview, "Expand all" draws everything, and
// Find node reveals a node inside a collapsed block. Fixtures: test/fixtures/acceptance/workspace-tnsw-macros and
// workspace-npqs (see SOURCES.md in each), over a memory store; only the StudioClient is faked.
import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { readView, writeView } from '@/app/collapsedRegions'
import { VIEW_BUDGET } from '@/domain/workflowBlocks'
import {
  ROOT,
  drawnEdges,
  drawnNodes,
  expandAll,
  findCanvas,
  inspector,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
} from '@/test/acceptance/canvasApp'

const UI = 30_000
const MACRO = 'npqs-export-phytosanitary-reg'
const WF = 'tnsw/npqs/npqs_workflow.json'

const boxes = (canvas: HTMLElement): HTMLElement[] => [...canvas.querySelectorAll<HTMLElement>('[data-region]')]

/** Waits for the macro's first drawing: START is never inside a block. */
async function openMacro() {
  const { store } = await loadFixture('workspace-tnsw-macros')
  const { user } = await renderOpenedApp(store, 'tnsw')
  const canvas = await openWorkflow(user, MACRO)
  await waitForNodes(canvas, 'START start')
  return { user, canvas }
}

describe('a large workflow opens as an overview', () => {
  it(
    'the NPQS macro opens with at most the budget of boxes, some of them collapsed blocks, and stores nothing',
    async () => {
      const { canvas } = await openMacro()
      await waitFor(() => expect(boxes(canvas).length).toBeGreaterThan(0))
      const shown = drawnNodes(canvas).length + boxes(canvas).length
      expect(shown).toBeLessThanOrEqual(VIEW_BUDGET)
      expect(drawnNodes(canvas).map((n) => n.getAttribute('aria-label'))).not.toContain('TASK n2_1_lab_testing')
      expect(readView(ROOT, WF)).toBeNull()
      expect(
        within(screen.getByRole('toolbar', { name: 'Canvas tools' })).queryByRole('button', {
          name: 'Collapse to overview',
        }),
      ).toBeNull()
    },
    UI,
  )

  it(
    '"Expand all" draws all 80 nodes and 111 edges, is remembered, and "Collapse to overview" goes back',
    async () => {
      const { user, canvas } = await openMacro()
      await expandAll(user, canvas, 'TASK n2_1_lab_testing')
      await waitFor(() => expect(drawnNodes(canvas)).toHaveLength(80))
      expect(drawnEdges(canvas)).toHaveLength(111)
      expect(boxes(canvas)).toHaveLength(0)
      expect(readView(ROOT, WF)).toEqual(new Set())
      await user.click(
        within(screen.getByRole('toolbar', { name: 'Canvas tools' })).getByRole('button', {
          name: 'Collapse to overview',
        }),
      )
      await waitFor(() => expect(drawnNodes(canvas).length + boxes(canvas).length).toBeLessThanOrEqual(VIEW_BUDGET))
      expect(readView(ROOT, WF)).toBeNull()
    },
    UI,
  )

  it(
    'a stored choice wins over the overview: with only the lab region collapsed, 75 nodes and its box are drawn',
    async () => {
      writeView(ROOT, WF, new Set(['lab_result_split']))
      const { canvas } = await openMacro()
      await waitForNodes(canvas, 'TASK n2_1_lab_testing')
      expect(drawnNodes(canvas)).toHaveLength(75)
      expect(boxes(canvas).map((b) => b.getAttribute('data-region'))).toEqual(['lab_result_split'])
    },
    UI,
  )

  it(
    'Find node reveals a node inside a collapsed block, selected and drawn',
    async () => {
      const { user, canvas } = await openMacro()
      await user.keyboard('/')
      await user.type(await screen.findByRole('combobox', { name: 'Find node' }), 'perform lab test')
      const options = await within(await screen.findByRole('listbox')).findAllByRole('option')
      await user.click(options[0])
      await waitForNodes(canvas, 'TASK n2_1_lab_testing')
      await waitFor(() => expect(node(canvas, 'TASK n2_1_lab_testing')).toHaveClass('selected'))
      expect(textOf(inspector())).toContain('n2_1_lab_testing')
      expect(readView(ROOT, WF)).not.toBeNull()
    },
    UI,
  )

  it(
    'a collapsed block’s box shows its details in the side panel and expands from there',
    async () => {
      const { user, canvas } = await openMacro()
      await waitFor(() => expect(boxes(canvas).length).toBeGreaterThan(0))
      const before = drawnNodes(canvas).length
      await user.click(within(boxes(canvas)[0]).getAllByText(/tasks? ·/)[0])
      const panel = inspector()
      const expand = await within(panel).findByRole('button', { name: /^Expand (block|region)$/ })
      expect(textOf(panel)).toMatch(/Inside: /)
      await user.click(expand)
      await waitFor(() => expect(drawnNodes(canvas).length).toBeGreaterThan(before))
    },
    UI,
  )
})

describe('a small workflow opens fully expanded', () => {
  it(
    'npqs_visual_sample_draw draws every node and no box',
    async () => {
      const { store, workspace } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      await openWorkflow(user, 'npqs_visual_sample_draw')
      const canvas = await findCanvas()
      await waitForNodes(canvas, 'START start')
      const artifact = workspace.bundles.flatMap((b) => b.artifacts).find((a) => a.ref.id === 'npqs_visual_sample_draw')
      const count = artifact?.model?.kind === 'workflow' ? artifact.model.value.nodes.length : -1
      await waitFor(() => expect(drawnNodes(canvas)).toHaveLength(count))
      expect(boxes(canvas)).toHaveLength(0)
    },
    UI,
  )
})
