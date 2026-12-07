// Acceptance tests for #5 (edit workflows), ui layer: the app over a memory store wrapped by spyStore, which records
// every applyChange; only the StudioClient is faked. Every case uses the keyboard and labelled controls, not pointer drag.
// Fixtures: test/fixtures/acceptance/workspace-npqs and workspace-npqs-apply (see SOURCES.md in each); some cases edit
// a file in the store first (noted per case).
import { describe, expect, it } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { parseEditorMeta } from '@/domain/editorMeta'
import { createMemoryStore, etagOf } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { findEntry } from '@/domain/plugins/catalogue'
import { nodeSize } from '@/canvas/graph/layout'
import type { NodeKind } from '@/canvas/graph/workflowGraph'
import {
  centreOf,
  drawnEdges,
  drawnNodes,
  edge,
  findCanvas,
  inspector,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
  workflowButton,
} from '@/test/acceptance/canvasApp'
import { crumbButton, findTaskPanel, openTaskButton } from '@/test/acceptance/drilldownApp'
import { WF } from '@/test/acceptance/fixtureFiles'
import { turnOnEdit } from '@/test/acceptance/editMode'
import {
  clearSelection,
  commitField,
  field,
  findField,
  findPalette,
  findToolbar,
  openEditable,
  palette,
  paletteGroup,
  pressSave,
  pressUndo,
  selectEdge,
  selectNode,
  showsDirty,
  toolbar,
  toolbarButton,
  writtenPaths,
  writtenText,
} from '@/test/acceptance/editorApp'

const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'
const REVIEW_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'
const REVIEW_LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/review_workflow.layout'
const APPLY_WF = 'tnsw/npqs/1-apply/workflow.json'
const MACRO_NAME = 'NPQS Draw Sample (Visual Inspection)'
const REVIEW = 'npqs-visual-sample-draw--review-workflow'
const UI = 30_000

const altArrow = (key: 'ArrowRight' | 'ArrowLeft' | 'ArrowUp' | 'ArrowDown') => `{Alt>}{${key}}{/Alt}`
const dialog = () => screen.queryByRole('alertdialog')

/** The drawn node's box, from its centre and #2's size for its kind (the first word of its name). */
function boxOf(el: HTMLElement) {
  const kind = (el.getAttribute('aria-label') ?? '').split(' ')[0] as NodeKind
  const known: NodeKind[] = ['START', 'END', 'TASK', 'GATEWAY', 'SPLIT_TASK', 'TIMER', 'SIGNALING']
  return { ...centreOf(el), ...nodeSize(known.includes(kind) ? kind : 'unknown') }
}

describe('AT-7: the palette offers the workspace’s templates by level and plugin', () => {
  it(
    'AT-7: the task-level workflow lists step templates by plugin; the macro lists the task template',
    async () => {
      const { user, store } = await openEditable('workspace-npqs', 'npqs', REVIEW)
      const ws = await openWorkspace(store)
      await findPalette()

      const types = paletteGroup('Node types')
      for (const name of [
        'Add START',
        'Add END',
        'Add TASK',
        'Add GATEWAY EXCLUSIVE_SPLIT',
        'Add GATEWAY EXCLUSIVE_JOIN',
      ]) {
        expect(within(types).getByRole('button', { name })).toBeInTheDocument()
      }
      expect(within(types).getAllByRole('button')).toHaveLength(5)
      const userInput = paletteGroup(findEntry(ws.plugins, 'USER_INPUT')!.descriptor.title)
      expect(
        within(userInput)
          .getAllByRole('button')
          .map((b) => b.textContent),
      ).toHaveLength(1)
      within(userInput).getByRole('button', { name: /npqs-visual-sample-draw--officer-review/ })
      const authApi = paletteGroup(findEntry(ws.plugins, 'AUTH_API_CALL')!.descriptor.title)
      expect(within(authApi).getAllByRole('button')).toHaveLength(1)
      within(authApi).getByRole('button', { name: /npqs-sample-draw--notify-decision/ })
      expect(within(palette()).queryByRole('group', { name: 'Task templates' })).toBeNull()
      expect(within(palette()).queryByRole('button', { name: /npqs-visual-sample-draw--review$/ })).toBeNull()

      await user.click(crumbButton('npqs'))
      const macro = await openWorkflow(user, 'npqs_visual_sample_draw')
      await waitForNodes(macro, 'START start')
      await findPalette()
      const tasks = paletteGroup('Task templates')
      within(tasks).getByRole('button', { name: /npqs-visual-sample-draw--review$/ })
      expect(within(palette()).queryByRole('button', { name: /officer-review|notify-decision/ })).toBeNull()
      expect(
        within(palette()).queryByRole('group', { name: findEntry(ws.plugins, 'USER_INPUT')!.descriptor.title }),
      ).toBeNull()
    },
    UI,
  )
})

describe('AT-8: build a branch with the keyboard and save it', () => {
  it(
    'AT-8: delete e2, add an EXCLUSIVE_SPLIT, wire it with a condition, Ctrl+S: one change, both files',
    async () => {
      const { user, canvas, store, calls, files } = await openEditable(
        'workspace-npqs',
        'npqs',
        'npqs_visual_sample_draw',
      )

      ;(edge(canvas, 'edge e2') as HTMLElement).focus()
      await user.keyboard('{Delete}')
      await waitFor(() => expect(drawnEdges(canvas).map((e) => e.getAttribute('aria-label'))).toEqual(['edge e1']))

      const add = within(await findPalette()).getByRole('button', { name: 'Add GATEWAY EXCLUSIVE_SPLIT' })
      add.focus()
      await user.keyboard('{Enter}')
      await waitForNodes(canvas, 'GATEWAY gateway_1')

      await selectNode(user, canvas, 'TASK review_application')
      await user.type(await findField('Add edge to'), 'gateway_1')
      await user.click(within(inspector()).getByRole('button', { name: 'Add edge' }))
      await selectNode(user, canvas, 'GATEWAY gateway_1')
      await user.type(await findField('Add edge to'), 'end')
      await user.click(within(inspector()).getByRole('button', { name: 'Add edge' }))
      await commitField(user, 'Condition', "command == 'approve'")
      await waitFor(() => expect(showsDirty()).toBe(true))

      await pressSave(user)
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(writtenPaths(calls[0])).toEqual([WF, LAYOUT].sort())

      const text = writtenText(calls[0], WF)
      const saved = JSON.parse(text) as {
        id: string
        name: string
        nodes: { id: string; type: string; gateway_type?: string }[]
        edges: { id: string; source_id: string; target_id: string; condition?: string }[]
      }
      const original = JSON.parse(files[WF]) as typeof saved
      expect(saved.nodes.map((n) => n.id)).toEqual(['start', 'review_application', 'end', 'gateway_1'])
      expect(saved.nodes[3]).toEqual({ id: 'gateway_1', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' })
      expect(saved.edges).toEqual([
        original.edges[0],
        { id: 'e2', source_id: 'review_application', target_id: 'gateway_1' },
        { id: 'e3', source_id: 'gateway_1', target_id: 'end', condition: "command == 'approve'" },
      ])
      // `id`, `name` and review_application (with its input_mapping) are byte-identical, in place.
      const before = files[WF].split('\n')
      const through = before.findIndex((l) => l.includes('"consignmentId": "consignmentId"')) + 1
      expect(before[through].trim()).toBe('}')
      expect(text.split('\n').slice(0, through + 1)).toEqual(before.slice(0, through + 1))

      const layout = parseEditorMeta(writtenText(calls[0], LAYOUT))
      expect([...layout!.nodes.keys()].sort()).toEqual(['end', 'gateway_1', 'review_application', 'start'])
      await waitFor(() => expect(showsDirty()).toBe(false))

      // Reopening the workspace shows the same graph at the saved positions.
      const after = store.files()
      cleanup()
      // A reload starts from the bare address; the one above still names the open workflow.
      window.history.replaceState(null, '', '/')
      const reopened = createMemoryStore(after)
      const { user: again } = await renderOpenedApp(reopened, 'npqs')
      const canvas2 = await openWorkflow(again, 'npqs_visual_sample_draw')
      await waitForNodes(canvas2, 'GATEWAY gateway_1')
      expect(drawnNodes(canvas2).map((n) => n.getAttribute('aria-label'))).toEqual([
        'START start',
        'TASK review_application',
        'END end',
        'GATEWAY gateway_1',
      ])
      expect(drawnEdges(canvas2).map((e) => e.getAttribute('aria-label'))).toEqual(['edge e1', 'edge e2', 'edge e3'])
      for (const n of drawnNodes(canvas2)) {
        const id = (n.getAttribute('aria-label') ?? '').split(' ')[1]
        const at = layout!.nodes.get(id)!
        expect(centreOf(n), id).toEqual({ x: at.x, y: at.y })
      }
    },
    UI,
  )
})

describe('AT-10: moving nodes only writes the layout', () => {
  it(
    'AT-10: Alt+ArrowRight on START start, then Save: one write, the layout file; workflow.json unchanged',
    async () => {
      const { user, canvas, store, calls, files } = await openEditable(
        'workspace-npqs',
        'npqs',
        'npqs_visual_sample_draw',
      )
      const before = centreOf(node(canvas, 'START start'))
      node(canvas, 'START start').focus()
      await user.keyboard(altArrow('ArrowRight'))
      await waitFor(() => expect(centreOf(node(canvas, 'START start'))).toEqual({ x: before.x + 10, y: before.y }))

      await user.click(toolbarButton('Save'))
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(calls[0].writes.map((w) => w.path)).toEqual([LAYOUT])
      expect(store.files()[WF]).toBe(files[WF])
      const layout = parseEditorMeta(store.files()[LAYOUT])
      expect(layout!.nodes.get('start')).toEqual({ x: before.x + 10, y: before.y })
      expect([...layout!.nodes.keys()].sort()).toEqual(['end', 'review_application', 'start'])
    },
    UI,
  )
})

describe('AT-11: mapping keys are stored as typed', () => {
  it(
    'AT-11: adding `reference_number?` to userform’s input_mapping adds one member line and a comma',
    async () => {
      const { user, canvas, calls, files } = await openEditable('workspace-npqs', 'npqs', REVIEW)
      await selectNode(user, canvas, 'TASK userform')
      await user.type(await findField('New input mapping key'), 'reference_number?')
      await user.type(field('New input mapping value'), 'submission.reference_number')
      await user.click(within(inspector()).getByRole('button', { name: 'Add input mapping row' }))
      expect(field('Input mapping row 3 key').value).toBe('reference_number?')
      expect(field('Input mapping row 3 value').value).toBe('submission.reference_number')

      await user.click(toolbarButton('Save'))
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(calls[0].writes.map((w) => w.path)).toEqual([REVIEW_WF])
      const text = writtenText(calls[0], REVIEW_WF)
      const userform = (JSON.parse(text) as { nodes: { id: string; input_mapping: Record<string, string> }[] }).nodes[1]
      expect(Object.entries(userform.input_mapping)).toEqual([
        ['submission?', 'submission'],
        ['submission.reference_number', 'reviewform.sample_number'],
        ['reference_number?', 'submission.reference_number'],
      ])
      const anchor = '        "submission.reference_number": "reviewform.sample_number"\n      },'
      expect(files[REVIEW_WF].split(anchor)).toHaveLength(2)
      expect(text).toBe(
        files[REVIEW_WF].replace(
          anchor,
          '        "submission.reference_number": "reviewform.sample_number",\n' +
            '        "reference_number?": "submission.reference_number"\n      },',
        ),
      )
    },
    UI,
  )
})

describe('AT-12: unsaved edits are not lost by navigation', () => {
  it(
    'AT-12: the npqs crumb asks; Keep editing keeps the edit; Discard changes leaves and writes nothing',
    async () => {
      const { user, calls, store, files } = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
      await commitField(user, 'Workflow name', 'Edited flow')
      await waitFor(() => expect(showsDirty()).toBe(true))

      await user.click(crumbButton('npqs'))
      let ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Keep editing' }))
      await waitFor(() => expect(dialog()).toBeNull())
      expect(screen.getByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
      expect(field('Workflow name').value).toBe('Edited flow')
      expect(showsDirty()).toBe(true)

      await user.click(crumbButton('npqs'))
      ask = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
      await user.click(within(ask).getByRole('button', { name: 'Discard changes' }))
      await waitFor(() => expect(workflowButton('npqs_visual_sample_draw')).toBeInTheDocument())
      expect(screen.queryByRole('region', { name: 'Workflow canvas' })).toBeNull()
      expect(calls).toHaveLength(0)
      expect(store.files()).toEqual(files)
    },
    UI,
  )
})

describe('AT-N1: an outside change is not overwritten', () => {
  it(
    'AT-N1: workflow.json changes in the store; Save is refused, nothing is written, the edits stay',
    async () => {
      const { user, canvas, store, files } = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
      await commitField(user, 'Workflow name', 'Edited flow')
      const end = centreOf(node(canvas, 'END end'))
      node(canvas, 'END end').focus()
      await user.keyboard(altArrow('ArrowDown'))
      await waitFor(() => expect(centreOf(node(canvas, 'END end'))).toEqual({ x: end.x, y: end.y + 10 }))

      const outside = files[WF].replace(MACRO_NAME, 'Changed on disk')
      store.setFile(WF, outside)
      await user.click(toolbarButton('Save'))

      await waitFor(() => expect(textOf(document.body)).toMatch(/changed since this editor opened it/))
      expect(textOf(document.body)).toContain(WF)
      expect(screen.getByRole('button', { name: 'Copy my workflow JSON' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Discard my edits and reload from disk' })).toBeInTheDocument()
      expect(store.files()[WF]).toBe(outside)
      expect(store.files()[LAYOUT]).toBeUndefined()
      expect(store.changes()).toHaveLength(0)

      expect(showsDirty()).toBe(true)
      expect(centreOf(node(canvas, 'END end'))).toEqual({ x: end.x, y: end.y + 10 })
      await clearSelection(user, canvas, 'START start')
      expect((await findField('Workflow name')).value).toBe('Edited flow')
    },
    UI,
  )
})

describe('AT-N2: no duplicate or empty ids', () => {
  it(
    'AT-N2: officer_review → end, e3 → e1 and e3 → "" are refused next to the field; nothing is saved',
    async () => {
      const { user, canvas, calls, store, files } = await openEditable(
        'workspace-npqs-apply',
        'tnsw',
        'npqs-apply-phyto-cert',
      )

      await selectNode(user, canvas, 'TASK officer_review')
      const nodeId = await commitField(user, 'Node id', 'end')
      expect(nodeId).toHaveAttribute('aria-invalid', 'true')
      expect(nodeId).toHaveAccessibleDescription(/\bend\b/)
      expect(nodeId).toHaveAccessibleDescription(/already|in use|used|duplicate/i)
      expect(node(canvas, 'TASK officer_review')).toBeInTheDocument()

      await selectEdge(user, canvas, 'e3')
      const edgeId = await commitField(user, 'Edge id', 'e1')
      expect(edgeId).toHaveAttribute('aria-invalid', 'true')
      expect(edgeId).toHaveAccessibleDescription(/\be1\b/)
      const empty = await commitField(user, 'Edge id', '')
      expect(empty).toHaveAttribute('aria-invalid', 'true')
      expect(empty).toHaveAccessibleDescription(/empty|required|blank|no id|needs an id/i)
      expect(edge(canvas, 'edge e3')).toBeInTheDocument()

      expect(showsDirty()).toBe(false)
      expect(toolbarButton('Save')).toBeDisabled()
      expect(toolbarButton('Undo')).toBeDisabled()
      await pressSave(user)
      expect(calls).toHaveLength(0)
      expect(store.files()[APPLY_WF]).toBe(files[APPLY_WF])
    },
    UI,
  )
})

describe('AT-N3: the minimum check blocks a broken save', () => {
  it(
    'AT-N3: delete START start and save: refused with "There is no START node"; applyChange not called',
    async () => {
      const { user, canvas, calls } = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
      node(canvas, 'START start').focus()
      await user.keyboard('{Delete}')
      await waitFor(() =>
        expect(drawnNodes(canvas).map((n) => n.getAttribute('aria-label'))).not.toContain('START start'),
      )
      await pressSave(user)
      await waitFor(() =>
        expect(
          screen
            .getAllByRole('alert')
            .map((a) => textOf(a))
            .join(' '),
        ).toContain('There is no START node'),
      )
      expect(calls).toHaveLength(0)
      expect(showsDirty()).toBe(true)
    },
    UI,
  )
})

describe('AT-N5: undoing back to the loaded state saves nothing', () => {
  it(
    'AT-N5: change name, move end, undo both, Ctrl+S: not dirty and no applyChange',
    async () => {
      const { user, canvas, calls } = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
      await commitField(user, 'Workflow name', 'Edited flow')
      const end = centreOf(node(canvas, 'END end'))
      node(canvas, 'END end').focus()
      await user.keyboard(altArrow('ArrowRight'))
      await waitFor(() => expect(centreOf(node(canvas, 'END end'))).toEqual({ x: end.x + 10, y: end.y }))
      expect(showsDirty()).toBe(true)

      node(canvas, 'END end').focus()
      await pressUndo(user)
      await waitFor(() => expect(centreOf(node(canvas, 'END end'))).toEqual(end))
      node(canvas, 'END end').focus()
      await pressUndo(user)
      await waitFor(() => expect(showsDirty()).toBe(false))

      node(canvas, 'END end').focus()
      await pressSave(user)
      expect(calls).toHaveLength(0)
      expect(showsDirty()).toBe(false)
      await clearSelection(user, canvas, 'START start')
      expect((await findField('Workflow name')).value).toBe(MACRO_NAME)
    },
    UI,
  )
})

describe('AT-N6: a workflow that didn’t load can’t be edited', () => {
  it(
    'AT-N6: review_workflow.json truncated: the load error shows, with no palette, editable field or save',
    async () => {
      const { store } = await loadFixture('workspace-npqs', (files) => {
        files[REVIEW_WF] = files[REVIEW_WF].split('\n').slice(0, 4).join('\n')
      })
      const { user } = await renderOpenedApp(store, 'npqs')
      await user.click(workflowButton(REVIEW))
      const alert = await screen.findByRole('alert', {}, { timeout: 3000 })
      expect(textOf(alert).length).toBeGreaterThan(0)
      expect(textOf(document.body)).toContain(REVIEW_WF)
      // Even with Edit pressed, nothing can be edited.
      turnOnEdit()
      expect(screen.queryByRole('region', { name: 'Palette' })).toBeNull()
      expect(screen.queryByRole('toolbar', { name: 'Workflow editing' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
      expect(screen.queryAllByRole('textbox')).toHaveLength(0)
      expect(screen.queryAllByRole('combobox')).toHaveLength(0)

      // A workflow that loaded, in the same workspace, is editable.
      await user.click(crumbButton('npqs'))
      const canvas = await openWorkflow(user, 'npqs_visual_sample_draw')
      await waitForNodes(canvas, 'START start')
      await findPalette()
      expect(toolbarButton('Save')).toBeInTheDocument()
    },
    UI,
  )
})

describe('AT-D4: React Flow’s own arrow movement is off', () => {
  it(
    'AT-D4: ArrowRight on a selected node moves the focus, not the node',
    async () => {
      const { user, canvas } = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
      await findToolbar()
      const start = centreOf(node(canvas, 'START start'))
      node(canvas, 'START start').focus()
      await user.keyboard(' ')
      await user.keyboard('{ArrowRight}')
      expect(document.activeElement).toBe(node(canvas, 'TASK review_application'))
      expect(centreOf(node(canvas, 'START start'))).toEqual(start)
      expect(showsDirty()).toBe(false)
      expect(toolbarButton('Undo')).toBeDisabled()
    },
    UI,
  )
})

describe('AT-D7: drilling into a task keeps the session', () => {
  it(
    'AT-D7: edit, click another node, open the task and return: no dialog; the edit and Undo are still there',
    async () => {
      const { user, canvas } = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
      await commitField(user, 'Workflow name', 'Edited flow')
      await selectNode(user, canvas, 'TASK review_application')
      expect(dialog()).toBeNull()
      await user.click(openTaskButton())
      await findTaskPanel()
      expect(dialog()).toBeNull()

      await user.click(crumbButton('npqs_visual_sample_draw'))
      const macro = await findCanvas()
      await waitForNodes(macro, 'START start')
      expect(dialog()).toBeNull()
      expect(showsDirty()).toBe(true)
      expect(toolbarButton('Undo')).toBeEnabled()
      await clearSelection(user, macro, 'START start')
      expect((await findField('Workflow name')).value).toBe('Edited flow')
      await user.click(toolbarButton('Undo'))
      await waitFor(() => expect(field('Workflow name').value).toBe(MACRO_NAME))
      expect(showsDirty()).toBe(false)
    },
    UI,
  )
})

describe('AT-D9: field drafts and the undo keys', () => {
  it(
    'AT-D9: Ctrl+Z inside "Condition" doesn’t undo a graph edit; a draft on node 3 doesn’t show on node 5',
    async () => {
      const { user, canvas, calls } = await openEditable('workspace-npqs-apply', 'tnsw', 'npqs-apply-phyto-cert')
      const start = centreOf(node(canvas, 'START start'))
      node(canvas, 'START start').focus()
      await user.keyboard(altArrow('ArrowDown'))
      await waitFor(() => expect(centreOf(node(canvas, 'START start'))).toEqual({ x: start.x, y: start.y + 10 }))

      await selectEdge(user, canvas, 'e_approve')
      const condition = await findField('Condition')
      await user.type(condition, ' x')
      expect(document.activeElement).toBe(condition)
      await pressUndo(user)
      expect(centreOf(node(canvas, 'START start'))).toEqual({ x: start.x, y: start.y + 10 })
      expect(toolbarButton('Undo')).toBeEnabled()
      await user.type(condition, '{Escape}')
      expect(condition.value).toBe("reviewerform.review_outcome == 'approve'")

      await selectNode(user, canvas, 'TASK officer_review')
      await user.type(await findField('Node name'), 'Draft name')
      node(canvas, 'END end').focus()
      await user.keyboard(' ')
      await waitFor(() => expect(field('Node id').value).toBe('end'))
      expect(field('Node name').value).toBe('')

      await pressSave(user)
      await waitFor(() => expect(calls).toHaveLength(1))
      const saved = JSON.parse(writtenText(calls[0], APPLY_WF)) as { nodes: { id: string; name?: string }[] }
      expect(saved.nodes.find((n) => n.id === 'end')).toEqual({ id: 'end', type: 'END' })
    },
    UI,
  )
})

describe('AT-D11: one editor session per workflow path', () => {
  it(
    'AT-D11: dirty at depth 1, the same workflow pushed shows the edits; save there, return, edit, save',
    async () => {
      const { user, store, calls } = await openEditable('workspace-npqs', 'npqs', REVIEW)
      await commitField(user, 'Workflow name', 'Edited once')

      await user.click(openTaskButton())
      await findTaskPanel()
      const taskCanvas = await findCanvas()
      await waitForNodes(taskCanvas, 'TASK userform')
      expect((await findField('Workflow name')).value).toBe('Edited once')
      expect(showsDirty()).toBe(true)
      await user.click(toolbarButton('Save'))
      await waitFor(() => expect(calls).toHaveLength(1))
      expect((JSON.parse(writtenText(calls[0], REVIEW_WF)) as { name: string }).name).toBe('Edited once')
      await waitFor(() => expect(showsDirty()).toBe(false))

      await user.click(crumbButton(REVIEW))
      const canvas = await findCanvas()
      await waitForNodes(canvas, 'START start')
      expect(dialog()).toBeNull()
      expect((await findField('Workflow name')).value).toBe('Edited once')
      await commitField(user, 'Workflow name', 'Edited twice')
      await user.click(toolbarButton('Save'))
      await waitFor(() => expect(calls).toHaveLength(2))
      const second = calls[1].writes.find((w) => w.path === REVIEW_WF)!
      expect(second.ifMatch).toBe(await etagOf(writtenText(calls[0], REVIEW_WF)))
      expect((JSON.parse(store.files()[REVIEW_WF]) as { name: string }).name).toBe('Edited twice')
      expect(textOf(document.body)).not.toMatch(/changed since this editor opened it/)
    },
    UI,
  )
})

describe('AT-D12: the task view edits the same session', () => {
  it(
    'AT-D12: a rename from the bundle list keeps focus in "Node id" and shows, editable, in the task view',
    async () => {
      const { user, canvas, calls } = await openEditable('workspace-npqs', 'npqs', REVIEW)
      await selectNode(user, canvas, 'TASK userform')
      const idField = await commitField(user, 'Node id', 'officer_form')
      await waitForNodes(canvas, 'TASK officer_form')
      expect(document.activeElement).toBe(field('Node id'))
      expect(field('Node id').value).toBe('officer_form')
      expect(idField).not.toHaveAttribute('aria-invalid', 'true')

      await clearSelection(user, canvas, 'TASK officer_form')
      await user.click(openTaskButton())
      await findTaskPanel()
      // Edit mode is per view; the task view's unsaved session shows once Edit is on.
      turnOnEdit()
      const taskCanvas = await findCanvas()
      await waitForNodes(taskCanvas, 'TASK officer_form')
      expect(drawnNodes(taskCanvas).map((n) => n.getAttribute('aria-label'))).toContain('TASK officer_form')
      await findPalette()
      expect(toolbar()).toBeInTheDocument()
      expect(showsDirty()).toBe(true)

      const at = centreOf(node(taskCanvas, 'TASK officer_form'))
      node(taskCanvas, 'TASK officer_form').focus()
      await user.keyboard(altArrow('ArrowDown'))
      await waitFor(() => expect(centreOf(node(taskCanvas, 'TASK officer_form'))).toEqual({ x: at.x, y: at.y + 10 }))
      await pressSave(user)
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(writtenPaths(calls[0])).toEqual([REVIEW_LAYOUT, REVIEW_WF].sort())
      expect((JSON.parse(writtenText(calls[0], REVIEW_WF)) as { nodes: { id: string }[] }).nodes[1].id).toBe(
        'officer_form',
      )
    },
    UI,
  )
})

describe('Decision: "Move edge earlier/later" only on split gateways', () => {
  it(
    'Decision: e2 (out of a TASK) has no reorder buttons; e_needs_info moves before e_approve and saves',
    async () => {
      const { user, canvas, calls } = await openEditable('workspace-npqs-apply', 'tnsw', 'npqs-apply-phyto-cert')
      await selectEdge(user, canvas, 'e2')
      await findField('Edge id')
      expect(within(inspector()).queryByRole('button', { name: 'Move edge earlier' })).toBeNull()
      expect(within(inspector()).queryByRole('button', { name: 'Move edge later' })).toBeNull()

      await selectEdge(user, canvas, 'e_needs_info')
      await waitFor(() => expect(field('Edge id').value).toBe('e_needs_info'))
      await user.click(within(inspector()).getByRole('button', { name: 'Move edge earlier' }))
      await pressSave(user)
      await waitFor(() => expect(calls).toHaveLength(1))
      const saved = JSON.parse(writtenText(calls[0], APPLY_WF)) as { edges: { id: string }[] }
      expect(saved.edges.map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e_needs_info', 'e_approve'])
    },
    UI,
  )
})

describe('Decision: a new node keeps its distance and doesn’t move the others', () => {
  it(
    'Decision: "Add TASK" places task_1 at least 12 px from every node; the other nodes stay where they were',
    async () => {
      const { user, canvas } = await openEditable('workspace-npqs', 'npqs', REVIEW)
      const before = new Map(drawnNodes(canvas).map((n) => [n.getAttribute('aria-label'), centreOf(n)]))
      await user.click(within(await findPalette()).getByRole('button', { name: 'Add TASK' }))
      await waitForNodes(canvas, 'TASK task_1')
      const added = boxOf(node(canvas, 'TASK task_1'))
      for (const n of drawnNodes(canvas)) {
        const name = n.getAttribute('aria-label')
        if (name === 'TASK task_1') continue
        expect(centreOf(n), name ?? '').toEqual(before.get(name))
        const b = boxOf(n)
        const apart =
          added.x + added.width / 2 + 12 <= b.x - b.width / 2 ||
          b.x + b.width / 2 + 12 <= added.x - added.width / 2 ||
          added.y + added.height / 2 + 12 <= b.y - b.height / 2 ||
          b.y + b.height / 2 + 12 <= added.y - added.height / 2
        expect(apart, `task_1 vs ${name}`).toBe(true)
      }
    },
    UI,
  )
})
