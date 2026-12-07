// Acceptance tests for #21b, ui layer, on the canvas and its inspector: spatial arrows (F2a), panning to the focused node
// (F2b), why activation did nothing (F2c), a step node's jump (F11), the overview toggle (F21), the selected node's style
// (F22), edge ends as links (F24), the workflow's level row (F25) and the mapping table without its hidden copy (TODO-2).
// Fixtures: test/fixtures/acceptance/workspace-npqs, workspace-npqs-apply, workspace-tnsw-npqs and workspace-tnsw-macros
// (see SOURCES.md in each), opened through the app over a memory store; only the StudioClient is faked. jsdom lays
// nothing out, so the cases that read the viewport use sizeLayout's 1024×768.
import { afterEach, describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { nodeSize } from '@/canvas/graph/layout'
import {
  centreOf,
  drawnNodes,
  edge,
  expandAll,
  findCanvas,
  inspector,
  labelled,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
  workflowDefinition,
  type User,
} from '@/test/acceptance/canvasApp'
import { trail, trailPattern } from '@/test/acceptance/drilldownApp'
import { selectEdge } from '@/test/acceptance/editorApp'
import { turnOnEdit } from '@/test/acceptance/editMode'
import { sizeLayout, viewportOf } from '@/test/acceptance/panelApp'

const UI = 30_000
const WIDTH = 1024
const HEIGHT = 768
const BIG_MACRO = 'npqs-export-phytosanitary-reg'
const HINT = 'Double-click or press Enter to open'

let restoreLayout: () => void = () => {}
afterEach(() => {
  restoreLayout()
  restoreLayout = () => {}
})

async function openNpqsMacro(): Promise<{ user: User; canvas: HTMLElement }> {
  const { store } = await loadFixture('workspace-npqs')
  const { user } = await renderOpenedApp(store, 'npqs')
  const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
  await waitForNodes(canvas, 'START start')
  return { user, canvas }
}

async function openBigMacro(): Promise<{ user: User; canvas: HTMLElement }> {
  restoreLayout = sizeLayout(WIDTH, HEIGHT)
  const { store } = await loadFixture('workspace-tnsw-macros')
  const { user } = await renderOpenedApp(store, 'tnsw')
  const canvas = await openWorkflow(user, BIG_MACRO)
  await expandAll(user, canvas, 'TASK n2_1_lab_testing')
  return { user, canvas }
}

/** Where a drawn element's centre lands in the canvas under its reported viewport. */
function onScreen(canvas: HTMLElement, el: Element): { x: number; y: number } {
  const view = viewportOf(canvas)
  const c = centreOf(el)
  return { x: c.x * view.zoom + view.x, y: c.y * view.zoom + view.y }
}

/** The canvas's polite status region. */
const status = (canvas: HTMLElement): HTMLElement => within(canvas).getByRole('status')

describe('F2a: spatial arrow keys', () => {
  it(
    'F2a: → from START focuses review_application and ← goes back; Shift+→ on START focuses edge e1',
    async () => {
      const { user, canvas } = await openNpqsMacro()
      node(canvas, 'START start').focus()
      await user.keyboard('{ArrowRight}')
      expect(document.activeElement).toBe(node(canvas, 'TASK review_application'))
      await user.keyboard('{ArrowLeft}')
      expect(document.activeElement).toBe(node(canvas, 'START start'))
      await user.keyboard('{Shift>}{ArrowRight}{/Shift}')
      expect(document.activeElement).toBe(edge(canvas, 'edge e1'))
      await user.keyboard('{ArrowRight}')
      expect(document.activeElement).toBe(node(canvas, 'TASK review_application'))
    },
    UI,
  )

  it(
    'F2a: Alt+Shift+→ is still #5’s 50 px move and leaves focus on the node',
    async () => {
      const { user } = await openNpqsMacro()
      // Moving a node is editing, so it needs Edit on.
      turnOnEdit()
      const canvas = await findCanvas()
      await waitForNodes(canvas, 'START start')
      const before = centreOf(node(canvas, 'START start'))
      node(canvas, 'START start').focus()
      await user.keyboard('{Alt>}{Shift>}{ArrowRight}{/Shift}{/Alt}')
      await waitFor(() => expect(centreOf(node(canvas, 'START start'))).toEqual({ x: before.x + 50, y: before.y }))
      expect(document.activeElement).toBe(node(canvas, 'START start'))
    },
    UI,
  )

  it(
    'F2a: on the macro, ↓ from one of route_split’s branch targets focuses a sibling below it in its column',
    async () => {
      const { workspace, store } = await loadFixture('workspace-tnsw-macros')
      restoreLayout = sizeLayout(WIDTH, HEIGHT)
      const { user } = await renderOpenedApp(store, 'tnsw')
      const canvas = await openWorkflow(user, BIG_MACRO)
      await expandAll(user, canvas, 'TASK n2_1_lab_testing')
      const definition = workflowDefinition(workspace, 'tnsw', BIG_MACRO)
      const targets = new Set(definition.edges.filter((e) => e.source_id === 'route_split').map((e) => e.target_id))
      const drawn = drawnNodes(canvas)
      const idOf = (el: HTMLElement) => el.getAttribute('aria-label')!.replace(/^\S+ /, '')
      const width = nodeSize('TASK').width
      // The nearest drawn node below, in the same column (centre x within the box's width).
      const below = (from: HTMLElement): HTMLElement | undefined => {
        const c = centreOf(from)
        return drawn
          .filter((el) => el !== from)
          .filter((el) => Math.abs(centreOf(el).x - c.x) <= width / 2 && centreOf(el).y > c.y)
          .sort((a, b) => centreOf(a).y - centreOf(b).y)[0]
      }
      const from = drawn.find((el) => {
        if (!targets.has(idOf(el))) return false
        const next = below(el)
        return next !== undefined && targets.has(idOf(next))
      })
      expect(from, 'a branch target of route_split with a sibling below it in its column').toBeDefined()
      const sibling = below(from!)!

      from!.focus()
      await user.keyboard('{ArrowDown}')
      expect(document.activeElement).toBe(sibling)
      await user.keyboard('{ArrowUp}')
      expect(document.activeElement).toBe(from)
    },
    UI,
  )
})

describe('F2b: moving focus pans the node into view', () => {
  it(
    'F2b: pressing → along the macro keeps the focused node inside the canvas, panning when it would leave',
    async () => {
      const { user, canvas } = await openBigMacro()
      node(canvas, 'START start').focus()
      const first = viewportOf(canvas)
      let panned = false
      for (let i = 0; i < 15; i++) {
        await user.keyboard('{ArrowRight}')
        const focused = document.activeElement
        expect(focused, `press ${i + 1}: a drawn node has focus`).not.toBeNull()
        expect(canvas.contains(focused)).toBe(true)
        await waitFor(() => {
          const at = onScreen(canvas, focused!)
          expect(at.x, `press ${i + 1}: x on screen`).toBeGreaterThanOrEqual(0)
          expect(at.x, `press ${i + 1}: x on screen`).toBeLessThanOrEqual(WIDTH)
          expect(at.y, `press ${i + 1}: y on screen`).toBeGreaterThanOrEqual(0)
          expect(at.y, `press ${i + 1}: y on screen`).toBeLessThanOrEqual(HEIGHT)
        })
        const now = viewportOf(canvas)
        if (now.x !== first.x || now.y !== first.y) panned = true
      }
      expect(panned, 'the viewport moved to follow focus').toBe(true)
    },
    UI,
  )
})

describe('F2c: activation says why nothing opened', () => {
  it(
    'F2c: Enter on a selected gateway shows "Gateways don’t open" in the canvas status',
    async () => {
      const { store } = await loadFixture('workspace-npqs-apply')
      const { user } = await renderOpenedApp(store, 'tnsw')
      const canvas = await openWorkflow(user, 'npqs-apply-phyto-cert')
      await waitForNodes(canvas, 'GATEWAY review_gateway')
      await user.click(node(canvas, 'GATEWAY review_gateway'))
      node(canvas, 'GATEWAY review_gateway').focus()
      await user.keyboard('{Enter}')
      await waitFor(() => expect(textOf(status(canvas))).toMatch(/Gateways don[’']t open/))
      expect(screen.getByRole('region', { name: 'Workflow canvas' })).toBe(canvas)
    },
    UI,
  )
})

describe('F11: a step node opens the workflow its step links to', () => {
  async function openAtSite(): Promise<{ user: User; canvas: HTMLElement }> {
    const { store } = await loadFixture('workspace-tnsw-npqs')
    const { user } = await renderOpenedApp(store, 'tnsw')
    const canvas = await openWorkflow(user, 'npqs-visual-sample-draw-at-site')
    await waitForNodes(canvas, 'TASK officer_draw')
    return { user, canvas }
  }

  it(
    'F11: selecting officer_draw gives the primary "Open agency workflow npqs_visual_sample_draw", with the hint, and it opens it',
    async () => {
      const { user, canvas } = await openAtSite()
      await user.click(node(canvas, 'TASK officer_draw'))
      const primary = await within(inspector()).findByRole('button', {
        name: 'Open agency workflow npqs_visual_sample_draw',
      })
      expect(textOf(primary)).toMatch(/^Open agency workflow\s*›$/)
      expect(textOf(inspector())).toContain(HINT)

      await user.click(primary)
      const agency = await findCanvas()
      await waitForNodes(agency, 'TASK review_application')
      expect(trail()).toMatch(trailPattern(['officer_draw', 'npqs', 'npqs_visual_sample_draw'], { anchorStart: false }))
    },
    UI,
  )

  it(
    'F11: Enter on the selected officer_draw node opens npqs_visual_sample_draw too',
    async () => {
      const { user, canvas } = await openAtSite()
      await user.click(node(canvas, 'TASK officer_draw'))
      await within(inspector()).findByRole('button', { name: 'Open agency workflow npqs_visual_sample_draw' })
      node(canvas, 'TASK officer_draw').focus()
      await user.keyboard('{Enter}')
      const agency = await findCanvas()
      await waitForNodes(agency, 'TASK review_application')
      expect(trail()).toMatch(trailPattern(['officer_draw', 'npqs', 'npqs_visual_sample_draw'], { anchorStart: false }))
    },
    UI,
  )

  it(
    'F11: a gateway shows no open hint and no primary',
    async () => {
      const { store } = await loadFixture('workspace-npqs-apply')
      const { user } = await renderOpenedApp(store, 'tnsw')
      const canvas = await openWorkflow(user, 'npqs-apply-phyto-cert')
      await waitForNodes(canvas, 'GATEWAY review_gateway')
      await user.click(node(canvas, 'GATEWAY review_gateway'))
      await waitFor(() => expect(textOf(inspector())).toContain('review_gateway'))
      expect(textOf(inspector())).not.toContain(HINT)
      expect(within(inspector()).queryByRole('button', { name: /^Open / })).toBeNull()
    },
    UI,
  )
})

describe('F21: the overview can be hidden', () => {
  it(
    'F21: with the macro out of view, "Hide overview" removes the minimap and flips aria-pressed; "Show overview" brings it back',
    async () => {
      const { user, canvas } = await openBigMacro()
      await waitFor(() => expect(canvas.querySelector('.react-flow__minimap')).not.toBeNull())
      const hide = within(canvas).getByRole('button', { name: 'Hide overview' })
      const pressed = hide.getAttribute('aria-pressed')
      expect(pressed === 'true' || pressed === 'false').toBe(true)

      await user.click(hide)
      await waitFor(() => expect(canvas.querySelector('.react-flow__minimap')).toBeNull())
      const show = within(canvas).getByRole('button', { name: 'Show overview' })
      expect(show.getAttribute('aria-pressed')).toBe(pressed === 'true' ? 'false' : 'true')

      await user.click(show)
      await waitFor(() => expect(canvas.querySelector('.react-flow__minimap')).not.toBeNull())
      expect(within(canvas).getByRole('button', { name: 'Hide overview' }).getAttribute('aria-pressed')).toBe(pressed)
    },
    UI,
  )
})

describe('F22: the selected node is marked with studio-selected', () => {
  it(
    'F22: the selected node’s body has the studio-selected class and no offset outline',
    async () => {
      const { user, canvas } = await openNpqsMacro()
      await user.click(node(canvas, 'TASK review_application'))
      await waitFor(() => {
        const el = node(canvas, 'TASK review_application')
        expect(el.matches('.studio-selected') || el.querySelector('.studio-selected') !== null).toBe(true)
      })
      const el = node(canvas, 'TASK review_application')
      expect(el.querySelector('[class*="outline-offset"]')).toBeNull()
      const other = node(canvas, 'START start')
      expect(other.matches('.studio-selected') || other.querySelector('.studio-selected') !== null).toBe(false)
    },
    UI,
  )
})

describe('F24: an edge’s ends are links with no indent', () => {
  it(
    'F24: From and To are link-styled buttons, not ghost buttons, with no margin or padding offset class',
    async () => {
      const { user, canvas } = await openNpqsMacro()
      await selectEdge(user, canvas, 'e1')
      const panel = inspector()
      const from = await within(panel).findByRole('button', { name: 'start' })
      const to = within(panel).getByRole('button', { name: 'review_application' })
      for (const end of [from, to]) {
        expect(end).toHaveClass('rt-Link')
        expect(end).not.toHaveClass('rt-Button')
        expect(end.className).not.toMatch(/(^|\s)!?-?(ml|mx|pl|px)-/)
      }
    },
    UI,
  )
})

describe('F25: the level row reads as words, with the reasons behind "Why?"', () => {
  it(
    'F25: the macro shows "Macro workflow" and "inferred"; the reasons sit in a closed details named "Why?"',
    async () => {
      const { canvas } = await openBigMacro()
      expect(canvas).toBeInTheDocument()
      const panel = inspector()
      await waitFor(() => expect(textOf(panel)).toMatch(labelled('Level', 'Macro workflow')))
      expect(textOf(panel)).toMatch(/Macro workflow\s+inferred/)
      const why = [...panel.querySelectorAll('details')].find((d) => {
        const summary = d.querySelector('summary')
        return summary !== null && textOf(summary) === 'Why?'
      })
      expect(why, 'a details element whose summary is "Why?"').toBeDefined()
      expect(why!.open).toBe(false)
      expect(why!.querySelectorAll('li').length).toBeGreaterThan(0)
      // Nothing of the reasons sits outside it.
      const outside = [...panel.querySelectorAll('li')].filter((li) => !why!.contains(li))
      for (const li of why!.querySelectorAll('li')) expect(outside.map((o) => textOf(o))).not.toContain(textOf(li))
    },
    UI,
  )
})

describe('TODO-2: the mapping table has no hidden text copy', () => {
  it(
    'TODO-2: review_application’s input mapping has no aria-hidden .sr-only copy, and its inputs hold the values',
    async () => {
      const { user } = await openNpqsMacro()
      // The mapping table's inputs are edit mode's; view mode shows the values as text.
      turnOnEdit()
      const canvas = await findCanvas()
      await waitForNodes(canvas, 'TASK review_application')
      await user.click(node(canvas, 'TASK review_application'))
      const table = await within(inspector()).findByRole('table', { name: /input mapping/i })
      expect(table.querySelectorAll('.sr-only[aria-hidden="true"]')).toHaveLength(0)
      const rows = within(table)
        .getAllByRole('row')
        .filter((r) => within(r).queryAllByRole('columnheader').length === 0)
      expect(rows).toHaveLength(4)
      const values = rows.map((r) =>
        within(r)
          .getAllByRole('cell')
          .slice(0, 2)
          .map((c) => {
            const input = c.querySelector('input')
            expect(input, 'an input in each key and value cell').not.toBeNull()
            return input!.value
          }),
      )
      expect(values.map((v) => v[1])).toEqual(['callbackToken', 'submission', 'taskId', 'consignmentId'])
      expect(values[0][0]).toBe('callbackToken')
      expect(values[2][0]).toBe('taskId')
      expect(values[3][0]).toBe('consignmentId')
    },
    UI,
  )
})
