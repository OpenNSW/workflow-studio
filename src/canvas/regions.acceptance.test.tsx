// Acceptance tests for #21a, ui layer: collapsible regions. AT-7 (collapse a batch region) and the design's cases: collapse
// state lives in browser storage and never in a file; geometry edits are off while anything is collapsed; the region box
// can't be deleted or moved; region names are undoable edits saved in .layout and re-keyed with their split; a `regions`
// that isn't a list makes names read-only.
// Fixture: test/fixtures/acceptance/workspace-tnsw-macros (see SOURCES.md there), npqs_workflow.json, opened through the
// app over a memory store wrapped by spyStore; only the StudioClient is faked. Some cases write a .layout first.
import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { layoutPathFor } from '@/shared/paths'
import { parseEditorMeta } from '@/domain/editorMeta'
import {
  centreOf,
  drawnNodes,
  edge,
  inspector,
  node,
  openWorkflow,
  ROOT,
  textOf,
  waitForNodes,
} from '@/test/acceptance/canvasApp'
import { crumbButton } from '@/test/acceptance/drilldownApp'
import {
  commitField,
  field,
  findField,
  openEditable,
  palette,
  pressSave,
  selectNode,
  showsDirty,
  toolbarButton,
  type EditableApp,
} from '@/test/acceptance/editorApp'
import { choosePanelTab } from '@/test/acceptance/panelApp'

const UI = 30_000
const MACRO = 'npqs-export-phytosanitary-reg'
const WF = 'tnsw/npqs/npqs_workflow.json'
const LAYOUT = layoutPathFor(WF)!
const STORAGE_KEY = 'workflow-studio.collapsed'
const LAB_MEMBERS = [
  'GATEWAY lab_result_split',
  'GATEWAY lab_result_join',
  'TASK n4_0b_lab_resubmit_draw',
  'TASK n4_0c_lab_resubmit_officer_draw',
  'TASK n2_1b_lab_resubmit_test',
]
const altArrow = (key: 'ArrowRight' | 'ArrowDown') => `{Alt>}{${key}}{/Alt}`

const layoutText = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`

async function openMacro(layout?: unknown): Promise<EditableApp> {
  return openEditable('workspace-tnsw-macros', 'tnsw', MACRO, {
    firstNode: 'GATEWAY lab_result_split',
    expandAll: true,
    edit: layout === undefined ? undefined : (files) => (files[LAYOUT] = layoutText(layout)),
  })
}

function regionBox(canvas: HTMLElement, split: string): HTMLElement | null {
  return canvas.querySelector<HTMLElement>(`[data-region="${split}"]`)
}

async function findRegionBox(canvas: HTMLElement, split: string): Promise<HTMLElement> {
  return waitFor(
    () => {
      const box = regionBox(canvas, split)
      expect(box, `region box ${split}`).not.toBeNull()
      return box!
    },
    { timeout: 3000 },
  )
}

const drawnNames = (canvas: HTMLElement): string[] => drawnNodes(canvas).map((n) => n.getAttribute('aria-label') ?? '')

async function collapseLab(app: EditableApp): Promise<HTMLElement> {
  await selectNode(app.user, app.canvas, 'GATEWAY lab_result_split')
  await app.user.click(await within(inspector()).findByRole('button', { name: 'Collapse region' }))
  return findRegionBox(app.canvas, 'lab_result_split')
}

function storedCollapsed(): Record<string, string[]> {
  const raw = localStorage.getItem(STORAGE_KEY)
  return raw === null ? {} : (JSON.parse(raw) as Record<string, string[]>)
}

describe('AT-7: collapse a batch region', () => {
  it(
    'AT-7: the lab result region collapses to one named box with its counts, keeps its edges, survives reopening and writes nothing',
    async () => {
      const app = await openMacro({
        schema: 'workflow-studio/layout@1',
        nodes: [],
        regions: [{ split: 'lab_result_split', name: 'Lab results' }],
      })
      const { user, calls, store, files } = app
      const box = await collapseLab(app)

      expect(box).toHaveAttribute('aria-label', 'region Lab results')
      expect(box).toHaveAttribute('aria-expanded', 'false')
      expect(box).not.toHaveAttribute('data-x')
      expect(textOf(box)).toContain('Lab results')
      expect(textOf(box)).toContain('3 tasks · 2 gateways')
      for (const name of LAB_MEMBERS) expect(drawnNames(app.canvas), name).not.toContain(name)
      expect(drawnNodes(app.canvas)).toHaveLength(80 - LAB_MEMBERS.length)

      const into = edge(app.canvas, 'edge e_lab_testing_to_split')
      expect(into.getAttribute('data-source')).toBe('n2_1_lab_testing')
      expect(into.getAttribute('data-target')).toBe('lab_result_split')
      const out = edge(app.canvas, 'edge e_lab_result_join_to_treatment_split')
      expect(out.getAttribute('data-source')).toBe('lab_result_join')
      expect(out.getAttribute('data-target')).toBe('gw_treatment_split')

      expect(calls).toHaveLength(0)
      expect(store.files()).toEqual(files)
      expect(showsDirty()).toBe(false)
      expect(storedCollapsed()).toEqual({ [`${ROOT}\u0000${WF}`]: ['lab_result_split'] })

      await user.click(crumbButton('tnsw'))
      expect(screen.queryByRole('alertdialog')).toBeNull()
      const reopened = await openWorkflow(user, MACRO)
      await waitForNodes(reopened, 'TASK n2_1_lab_testing')
      const again = await findRegionBox(reopened, 'lab_result_split')
      expect(again).toHaveAttribute('aria-label', 'region Lab results')
      expect(textOf(again)).toContain('3 tasks · 2 gateways')
      expect(drawnNames(reopened)).not.toContain('TASK n2_1b_lab_resubmit_test')
      expect(calls).toHaveLength(0)
      expect(store.files()).toEqual(files)
    },
    UI,
  )

  it(
    'AT-7: without a stored name the box is named after the split; Enter on it expands the region again',
    async () => {
      const app = await openMacro()
      const box = await collapseLab(app)
      expect(box).toHaveAttribute('aria-label', 'region Lab Test Result (Per Item)')

      box.focus()
      await app.user.keyboard('{Enter}')
      await waitFor(() => expect(regionBox(app.canvas, 'lab_result_split')).toBeNull())
      for (const name of LAB_MEMBERS) expect(drawnNames(app.canvas)).toContain(name)
      expect(storedCollapsed()).toEqual({})
      expect(app.calls).toHaveLength(0)
    },
    UI,
  )
})

describe('Design: the region box can’t be deleted, dragged or moved', () => {
  it(
    'Delete, Backspace and Alt+arrow on a focused box change nothing; its inspector offers no "Delete node"',
    async () => {
      const app = await openMacro()
      const box = await collapseLab(app)
      box.focus()
      await app.user.keyboard('{Delete}')
      await app.user.keyboard('{Backspace}')
      await app.user.keyboard(altArrow('ArrowRight'))
      expect(regionBox(app.canvas, 'lab_result_split')).not.toBeNull()
      for (const name of LAB_MEMBERS) expect(drawnNames(app.canvas)).not.toContain(name)
      expect(showsDirty()).toBe(false)
      await pressSave(app.user)
      expect(app.calls).toHaveLength(0)

      await app.user.click(regionBox(app.canvas, 'lab_result_split')!)
      const expand = await within(inspector()).findByRole('button', { name: 'Expand region' })
      expect(expand).toBeInTheDocument()
      expect(textOf(inspector())).toContain('lab_result_split')
      expect(within(inspector()).queryByRole('button', { name: /delete node/i })).toBeNull()
    },
    UI,
  )
})

describe('Design: geometry edits are off while a region is collapsed', () => {
  it(
    'Alt+arrow does nothing and says why; the Add tab disables the palette with "Expand all regions"; property edits work',
    async () => {
      const app = await openMacro()
      const { user, canvas } = app
      await collapseLab(app)
      const start = centreOf(node(canvas, 'START start'))
      node(canvas, 'START start').focus()
      await user.keyboard(altArrow('ArrowRight'))
      expect(centreOf(node(canvas, 'START start'))).toEqual(start)
      expect(showsDirty()).toBe(false)
      await waitFor(() =>
        expect(
          screen.getAllByRole('status').some((s) => /Expand all regions to move or add nodes/.test(textOf(s))),
        ).toBe(true),
      )

      choosePanelTab('Add')
      const add = palette()
      expect(textOf(add.closest('[role="tabpanel"]') ?? add)).toContain('Expand all regions to move or add nodes')
      const entries = within(add).queryAllByRole('button')
      expect(entries.length).toBeGreaterThan(0)
      for (const b of entries) expect(b).toBeDisabled()

      choosePanelTab('Selection')
      await commitField(user, 'Workflow name', 'Renamed while collapsed')
      await waitFor(() => expect(showsDirty()).toBe(true))

      choosePanelTab('Add')
      await user.click(screen.getByRole('button', { name: 'Expand all regions' }))
      await waitFor(() => expect(regionBox(canvas, 'lab_result_split')).toBeNull())
      for (const b of within(palette()).queryAllByRole('button')) expect(b).toBeEnabled()
    },
    UI,
  )

  it(
    'an Alt+arrow run, then "Collapse all regions", a click and Save: only the move before the collapse is written',
    async () => {
      const app = await openMacro()
      const { user, canvas, calls } = app
      const before = new Map(
        drawnNodes(canvas).map((n) => [(n.getAttribute('aria-label') ?? '').split(' ')[1], centreOf(n)]),
      )
      expect(before.size).toBe(80)
      node(canvas, 'START start').focus()
      await user.keyboard(altArrow('ArrowRight'))
      await waitFor(() => expect(centreOf(node(canvas, 'START start')).x).toBe(before.get('start')!.x + 10))

      await user.click(
        within(screen.getByRole('toolbar', { name: 'Canvas tools' })).getByRole('button', {
          name: 'Collapse all regions',
        }),
      )
      await findRegionBox(canvas, 'route_split')
      await user.click(node(canvas, 'TASK n1_apply'))
      await pressSave(user)
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(calls[0].writes.map((w) => w.path)).toEqual([LAYOUT])
      const saved = parseEditorMeta(calls[0].writes[0].text)!
      expect(saved.nodes.get('start')).toEqual({ x: before.get('start')!.x + 10, y: before.get('start')!.y })
      for (const [id, centre] of before) {
        if (id !== 'start') expect(saved.nodes.get(id), id).toEqual(centre)
      }
    },
    UI,
  )
})

// A workspace that passes #7's save check (the partial tnsw-macros fixture is refused, as designed): workspace-npqs's
// macro with a batch region, lab_result_split → review_application → lab_result_join, put between start and end in
// memory. The split and join are shaped as in npqs_workflow.json (approved, 2026-11-30).
const NPQS_WF = 'npqs/npqs_visual_sample_draw/workflow.json'
const NPQS_LAYOUT = layoutPathFor(NPQS_WF)!

async function openValidRegion(): Promise<EditableApp> {
  return openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw', {
    firstNode: 'GATEWAY lab_result_split',
    edit: (files) => {
      const wf = JSON.parse(files[NPQS_WF]) as {
        nodes: Record<string, unknown>[]
        edges: Record<string, unknown>[]
      }
      wf.nodes.push(
        {
          id: 'lab_result_split',
          name: 'Lab Test Result (Per Item)',
          type: 'GATEWAY',
          gateway_type: 'BATCH_SPLIT',
          batch_gateway: { items_variable: 'commodities', id_field: 'id' },
        },
        {
          id: 'lab_result_join',
          name: 'Merge Per-Item Lab Test Results',
          type: 'GATEWAY',
          gateway_type: 'BATCH_JOIN',
          batch_join: { gateway_node_id: 'lab_result_split', items_variable: 'commodities', id_field: 'id' },
        },
      )
      wf.edges = [
        { id: 'e1', source_id: 'start', target_id: 'lab_result_split' },
        { id: 'e_split', source_id: 'lab_result_split', target_id: 'review_application' },
        { id: 'e2', source_id: 'review_application', target_id: 'lab_result_join' },
        { id: 'e_join', source_id: 'lab_result_join', target_id: 'end' },
      ]
      files[NPQS_WF] = `${JSON.stringify(wf, null, 2)}\n`
    },
  })
}

describe('Design: region names are edits', () => {
  it(
    'naming a region makes the editor dirty and is undoable; Save writes only .layout; renaming the split re-keys it',
    async () => {
      const app = await openValidRegion()
      const { user, canvas, calls, files, store } = app
      await selectNode(user, canvas, 'GATEWAY lab_result_split')
      expect((await findField('Region name')).value).toBe('Lab Test Result (Per Item)')

      await commitField(user, 'Region name', 'Lab results')
      await waitFor(() => expect(showsDirty()).toBe(true))
      await user.click(toolbarButton('Undo'))
      await waitFor(() => expect(showsDirty()).toBe(false))
      expect(field('Region name').value).toBe('Lab Test Result (Per Item)')
      await user.click(toolbarButton('Redo'))
      await waitFor(() => expect(showsDirty()).toBe(true))
      expect(field('Region name').value).toBe('Lab results')

      await user.click(toolbarButton('Save'))
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(calls[0].writes.map((w) => w.path)).toEqual([NPQS_LAYOUT])
      expect(store.files()[NPQS_WF]).toBe(files[NPQS_WF])
      const written = JSON.parse(calls[0].writes[0].text) as { regions: unknown }
      expect(written.regions).toEqual([{ split: 'lab_result_split', name: 'Lab results' }])
      await waitFor(() => expect(showsDirty()).toBe(false))

      await commitField(user, 'Node id', 'lab_split')
      await waitFor(() => expect(showsDirty()).toBe(true))
      await user.click(toolbarButton('Save'))
      await waitFor(() => expect(calls).toHaveLength(2))
      expect(calls[1].writes.map((w) => w.path).sort()).toEqual([NPQS_LAYOUT, NPQS_WF].sort())
      const rekeyed = JSON.parse(calls[1].writes.find((w) => w.path === NPQS_LAYOUT)!.text) as { regions: unknown }
      expect(rekeyed.regions).toEqual([{ split: 'lab_split', name: 'Lab results' }])
    },
    UI,
  )

  it(
    'a `regions` that isn’t a list shows a notice and the "Region name" field is read-only',
    async () => {
      const app = await openMacro({
        schema: 'workflow-studio/layout@1',
        nodes: [],
        regions: { lab_result_split: 'Lab' },
      })
      await waitFor(() => expect(textOf(document.body)).toContain("regions isn't a list; region names are read-only"))
      await selectNode(app.user, app.canvas, 'GATEWAY lab_result_split')
      expect(await findField('Region name')).toBeDisabled()
      expect(app.calls).toHaveLength(0)
    },
    UI,
  )
})
