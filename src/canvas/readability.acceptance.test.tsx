// Acceptance tests for #21a, ui layer: the largest workflow opens readable (AT-4), Find node (AT-5), path highlight
// (AT-6), names instead of keys (AT-8) and a gateway's branches (AT-9).
// Fixtures: test/fixtures/acceptance/workspace-tnsw-macros (npqs_workflow.json, 80 nodes) and workspace-npqs-apply (see
// SOURCES.md in each), opened through the app over a memory store; only the StudioClient is faked. jsdom lays nothing
// out, so sizeLayout gives the page's containers a 1024×768 size.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { READABLE_ZOOM } from '@/canvas/graph/layout'
import {
  centreOf,
  drawnEdges,
  drawnNodes,
  edge,
  expandAll,
  inspector,
  loadFixture,
  node,
  openWorkflow,
  rememberExpanded,
  renderOpenedApp,
  textOf,
  waitForNodes,
  workflowDefinition,
  type User,
} from '@/test/acceptance/canvasApp'
import { sizeLayout, viewportOf } from '@/test/acceptance/panelApp'
import { turnOnEdit } from '@/test/acceptance/editMode'

const UI = 30_000
const MACRO = 'npqs-export-phytosanitary-reg'
const WIDTH = 1024
const HEIGHT = 768

let restoreLayout: () => void = () => {}
beforeEach(() => {
  restoreLayout = sizeLayout(WIDTH, HEIGHT)
})
afterEach(() => {
  restoreLayout()
})

async function openMacro(): Promise<{ user: User; canvas: HTMLElement }> {
  const { store } = await loadFixture('workspace-tnsw-macros')
  rememberExpanded('tnsw/npqs/npqs_workflow.json')
  const { user } = await renderOpenedApp(store, 'tnsw')
  const canvas = await openWorkflow(user, MACRO)
  await waitForNodes(canvas, 'TASK n2_1_lab_testing')
  return { user, canvas }
}

/** Where a drawn node's centre lands on screen under the canvas's reported viewport. */
function onScreen(canvas: HTMLElement, el: HTMLElement): { x: number; y: number } {
  const view = viewportOf(canvas)
  const c = centreOf(el)
  return { x: c.x * view.zoom + view.x, y: c.y * view.zoom + view.y }
}

const pathOf = (el: Element): string | null => el.getAttribute('data-path')

describe('AT-4: the largest workflow opens readable', () => {
  it(
    'AT-4: npqs_workflow.json opens, and fits, at or above the readable zoom, with node names as visible text',
    async () => {
      const { user, canvas } = await openMacro()
      await waitFor(() => expect(viewportOf(canvas).zoom).toBeGreaterThanOrEqual(READABLE_ZOOM))

      const lab = node(canvas, 'TASK n2_1_lab_testing')
      expect(within(lab).getByText('Perform Lab Test')).toBeVisible()
      expect(lab.querySelector('[title="Perform Lab Test"]')).not.toBeNull()

      await user.click(within(canvas).getByRole('button', { name: 'fit view' }))
      await waitFor(() => expect(viewportOf(canvas).zoom).toBeGreaterThanOrEqual(READABLE_ZOOM))
      expect(viewportOf(canvas).zoom).toBeLessThanOrEqual(1)
      expect(within(node(canvas, 'TASK n2_1_lab_testing')).getByText('Perform Lab Test')).toBeVisible()

      node(canvas, 'START start').focus()
      await user.keyboard('0')
      await waitFor(() => expect(viewportOf(canvas).zoom).toBeGreaterThanOrEqual(READABLE_ZOOM))
      expect(within(canvas).getByRole('button', { name: 'Show whole workflow' })).toBeInTheDocument()
    },
    UI,
  )
})

describe('AT-5: Find node', () => {
  it(
    'AT-5: "/" opens Find node; "perform lab test" picks n2_1_lab_testing, which is selected and centred',
    async () => {
      const { user, canvas } = await openMacro()
      await user.keyboard('/')
      const find = await screen.findByRole('combobox', { name: 'Find node' })
      expect(find).toHaveFocus()
      await user.type(find, 'perform lab test')
      const options = await within(await screen.findByRole('listbox')).findAllByRole('option')
      expect(textOf(options[0])).toContain('Perform Lab Test')
      await user.click(options[0])

      await waitFor(() => expect(textOf(inspector())).toContain('n2_1_lab_testing'))
      const lab = node(canvas, 'TASK n2_1_lab_testing')
      expect(lab).toHaveClass('selected')
      await waitFor(() => {
        const at = onScreen(canvas, node(canvas, 'TASK n2_1_lab_testing'))
        expect(Math.abs(at.x - WIDTH / 2)).toBeLessThan(2)
        expect(Math.abs(at.y - HEIGHT / 2)).toBeLessThan(2)
      })
      expect(viewportOf(canvas).zoom).toBe(1)
    },
    UI,
  )

  it(
    'AT-5: a query with no match says so; "/" typed into a text field doesn’t open Find node',
    async () => {
      const { user } = await openMacro()
      await user.click(screen.getByRole('button', { name: 'Find node' }))
      const find = await screen.findByRole('combobox', { name: 'Find node' })
      await user.type(find, 'zzz nothing')
      expect(await screen.findByText('No node matches “zzz nothing”')).toBeInTheDocument()
      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Find node' })).toBeNull())

      // The "Workflow name" text field is edit mode's.
      turnOnEdit()
      const name = await within(inspector()).findByLabelText('Workflow name', { exact: true }, { timeout: 3000 })
      await user.click(name)
      await user.keyboard('/')
      expect(screen.queryByRole('combobox', { name: 'Find node' })).toBeNull()
      expect((name as HTMLInputElement).value).toContain('/')
    },
    UI,
  )
})

describe('AT-6: path highlight', () => {
  it(
    'AT-6: selecting n2_1_lab_testing marks its paths on and the other branches off; Escape clears it',
    async () => {
      const { user, canvas } = await openMacro()
      for (const el of [...drawnNodes(canvas), ...drawnEdges(canvas)]) expect(pathOf(el)).toBeNull()

      await user.click(node(canvas, 'TASK n2_1_lab_testing'))
      await waitFor(() => expect(pathOf(node(canvas, 'TASK n2_1_lab_testing'))).toBe('on'))
      for (const name of [
        'START start',
        'TASK n1_apply',
        'GATEWAY route_split',
        'TASK n4_0_draw_sample',
        'GATEWAY lab_result_split',
        'TASK n2_1b_lab_resubmit_test',
        'GATEWAY route_join',
        'END end_success',
      ]) {
        expect(pathOf(node(canvas, name)), name).toBe('on')
      }
      for (const name of [
        'TASK n_visual_sample_collect',
        'TASK n_visual_consignment_flow',
        'TASK n5_0_visual_inspection',
        'GATEWAY visual_system_result_split',
      ]) {
        expect(pathOf(node(canvas, name)), name).toBe('off')
      }
      expect(pathOf(edge(canvas, 'edge e_route_to_draw'))).toBe('on')
      expect(pathOf(edge(canvas, 'edge e_lab_testing_to_split'))).toBe('on')
      expect(pathOf(edge(canvas, 'edge e_route_to_sample'))).toBe('off')
      for (const el of [...drawnNodes(canvas), ...drawnEdges(canvas)]) expect(['on', 'off']).toContain(pathOf(el))

      node(canvas, 'TASK n2_1_lab_testing').focus()
      await user.keyboard('{Escape}')
      await waitFor(() => expect(pathOf(node(canvas, 'TASK n2_1_lab_testing'))).toBeNull())
      for (const el of [...drawnNodes(canvas), ...drawnEdges(canvas)]) expect(pathOf(el)).toBeNull()
    },
    UI,
  )
})

describe('AT-8: names, not keys', () => {
  it(
    'AT-8: applicant_submission shows "Applicant submission"; the inspector labels task_template_id as Step',
    async () => {
      const { store } = await loadFixture('workspace-npqs-apply')
      const { user } = await renderOpenedApp(store, 'tnsw')
      const canvas = await openWorkflow(user, 'npqs-apply-phyto-cert')
      await waitForNodes(canvas, 'TASK applicant_submission')

      const task = node(canvas, 'TASK applicant_submission')
      expect(within(task).getByText('Applicant submission')).toBeInTheDocument()
      expect(task.querySelector('[title="Applicant submission"]')).not.toBeNull()

      await user.click(task)
      await waitFor(() => expect(textOf(inspector())).toContain('npqs-apply-phyto-cert--user-input'))
      const text = textOf(inspector())
      const first = /(\S+)\s+task_template_id\b/.exec(text)
      expect(first, 'a label before task_template_id').not.toBeNull()
      expect(first![1]).toBe('Step')
      expect(text).toMatch(/\bStep task_template_id npqs-apply-phyto-cert--user-input\b/)
      const caption = within(inspector()).getAllByText('task_template_id', { exact: true })[0]
      expect(caption.textContent).toBe('task_template_id')
    },
    UI,
  )
})

describe('AT-9: gateway branches', () => {
  it(
    'AT-9: route_split’s inspector lists its out-edges in order, each with its target’s name and condition',
    async () => {
      const { store, workspace } = await loadFixture('workspace-tnsw-macros')
      const definition = workflowDefinition(workspace, 'tnsw', MACRO)
      const titleOf = new Map(definition.nodes.map((n) => [n.id, typeof n.name === 'string' ? n.name : n.id]))
      const { user } = await renderOpenedApp(store, 'tnsw')
      const canvas = await openWorkflow(user, MACRO)
      await expandAll(user, canvas, 'GATEWAY route_split')
      await user.click(node(canvas, 'GATEWAY route_split'))

      const list = await within(inspector()).findByRole('list', { name: 'Branches' })
      const expected = definition.edges
        .filter((e) => e.source_id === 'route_split')
        .map((e, i) => `Branch ${i + 1}: ${titleOf.get(e.target_id)} — ${e.condition ?? 'Otherwise'}`)
      expect(expected).toHaveLength(7)
      const items = within(list).getAllByRole('listitem')
      expect(items).toHaveLength(expected.length)
      expected.forEach((name, i) => expect(within(items[i]).getByRole('button', { name })).toBeInTheDocument())

      await user.click(within(list).getByRole('button', { name: expected[0] }))
      await waitFor(() => expect(textOf(inspector())).toContain('e_route_to_draw'))
    },
    UI,
  )

  it(
    'AT-9: a join lists its incoming branches',
    async () => {
      const { store } = await loadFixture('workspace-tnsw-macros')
      const { user } = await renderOpenedApp(store, 'tnsw')
      const canvas = await openWorkflow(user, MACRO)
      await expandAll(user, canvas, 'GATEWAY lab_result_join')
      await user.click(node(canvas, 'GATEWAY lab_result_join'))
      const list = await within(inspector()).findByRole('list', { name: 'Incoming branches' })
      expect(within(list).getAllByRole('button').length).toBeGreaterThan(0)
    },
    UI,
  )
})
