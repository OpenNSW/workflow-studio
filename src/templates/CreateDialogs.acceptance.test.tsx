// Acceptance tests for #6 (edit task templates and render configs), ui layer: "Create task" and "Create step" on a node
// added with #5's editor, saved with #5's pending edits in one change. The app runs over a memory store wrapped by
// spyStore, which records every applyChange; only the StudioClient is faked. The UI contract these cases drive is
// listed at the top of src/test/acceptance/templateApp.tsx.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there).
import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { parseEditorMeta } from '@/domain/editorMeta'
import { drawnNodes, edge, inspector, textOf, waitForNodes, type User } from '@/test/acceptance/canvasApp'
import { findTaskPanel, trail, trailPattern } from '@/test/acceptance/drilldownApp'
import { MANIFEST, WF } from '@/test/acceptance/fixtureFiles'
import {
  commitField,
  findField,
  findPalette,
  openEditable,
  selectNode,
  writtenPaths,
  writtenText,
} from '@/test/acceptance/editorApp'
import { findEditor, openReviewTaskSpied, setDialogField, settle, topField } from '@/test/acceptance/templateApp'

const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'
const REVIEW_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'
const REVIEW_LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/review_workflow.layout'
const NEW_DIR = 'npqs/npqs_visual_sample_draw/inspect-goods'
const UI = 30_000

interface Row {
  id: string
  kind: string
  version: string
  path: string
}

/** Adds a TASK node with #5's palette and renames it to `id`; it is left selected. */
async function addTaskNode(user: User, canvas: HTMLElement, id: string): Promise<void> {
  await user.click(within(await findPalette()).getByRole('button', { name: 'Add TASK' }))
  await waitForNodes(canvas, 'TASK task_1')
  await selectNode(user, canvas, 'TASK task_1')
  await commitField(user, 'Node id', id)
  await waitForNodes(canvas, `TASK ${id}`)
}

/** Opens the macro with a new TASK node `inspect_goods` (no task_template_id) selected. */
async function macroWithInspectGoods() {
  const app = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
  await addTaskNode(app.user, app.canvas, 'inspect_goods')
  return app
}

async function openCreateDialog(user: User, name: 'Create task' | 'Create step'): Promise<HTMLElement> {
  await user.click(await within(inspector()).findByRole('button', { name }, { timeout: 3000 }))
  return screen.findByRole('dialog', { name }, { timeout: 3000 })
}

describe('AT-11: create a task behind a macro TASK node', () => {
  it(
    'AT-11: one applyChange writes the three new files, the new layout, the macro and its layout, and 3 manifest rows',
    async () => {
      const { user, calls, files } = await macroWithInspectGoods()
      expect(within(inspector()).queryByRole('button', { name: 'Create step' })).toBeNull()
      const dialog = await openCreateDialog(user, 'Create task')
      expect(within(dialog).getByLabelText<HTMLInputElement>('Task id', { exact: true }).value).toBe('inspect-goods')
      expect(within(dialog).getByLabelText('Folder', { exact: true })).toBeInTheDocument()
      await user.click(within(dialog).getByRole('button', { name: 'Create' }))

      await waitFor(() => expect(calls).toHaveLength(1))
      const change = calls[0]
      const newLayout = `${NEW_DIR}/.layout/workflow.layout`
      expect(writtenPaths(change)).toEqual(
        [
          `${NEW_DIR}/task_template.json`,
          `${NEW_DIR}/workflow.json`,
          newLayout,
          `${NEW_DIR}/render.json`,
          WF,
          LAYOUT,
          MANIFEST,
        ].sort(),
      )

      const template = JSON.parse(writtenText(change, `${NEW_DIR}/task_template.json`)) as Record<string, unknown>
      expect(template).toMatchObject({
        id: 'inspect-goods',
        workflow_id: 'inspect-goods',
        render_config_id: 'inspect-goods:render',
      })

      const workflow = JSON.parse(writtenText(change, `${NEW_DIR}/workflow.json`)) as {
        id: string
        nodes: { id: string; type: string }[]
        edges: { source_id: string; target_id: string }[]
      }
      expect(workflow.id).toBe('inspect-goods')
      expect(workflow.nodes.map((n) => n.type)).toEqual(['START', 'END'])
      const [start, end] = workflow.nodes
      expect(workflow.edges).toHaveLength(1)
      expect(workflow.edges[0]).toMatchObject({ source_id: start.id, target_id: end.id })
      expect(parseEditorMeta(writtenText(change, newLayout))?.level).toBe('task')

      const render = JSON.parse(writtenText(change, `${NEW_DIR}/render.json`)) as Record<string, unknown>
      expect(render.id).toBe('inspect-goods:render')
      expect(render.sections).toEqual({})

      const macro = JSON.parse(writtenText(change, WF)) as { nodes: Record<string, unknown>[] }
      const original = JSON.parse(files[WF]) as { nodes: Record<string, unknown>[] }
      expect(macro.nodes.map((n) => n.id)).toEqual(['start', 'review_application', 'end', 'inspect_goods'])
      expect(macro.nodes.slice(0, 3)).toEqual(original.nodes)
      expect(macro.nodes[3]).toEqual({ id: 'inspect_goods', type: 'TASK', task_template_id: 'inspect-goods' })
      const macroLayout = parseEditorMeta(writtenText(change, LAYOUT))
      expect([...macroLayout!.nodes.keys()].sort()).toEqual(['end', 'inspect_goods', 'review_application', 'start'])

      const manifest = JSON.parse(writtenText(change, MANIFEST)) as { artifacts: Row[] }
      const before = (JSON.parse(files[MANIFEST]) as { artifacts: Row[] }).artifacts
      expect(manifest.artifacts.slice(0, before.length)).toEqual(before)
      expect(manifest.artifacts.slice(before.length)).toEqual([
        {
          id: 'inspect-goods',
          kind: 'task_template',
          version: '',
          path: 'npqs_visual_sample_draw/inspect-goods/task_template.json',
        },
        {
          id: 'inspect-goods',
          kind: 'workflow',
          version: '',
          path: 'npqs_visual_sample_draw/inspect-goods/workflow.json',
        },
        {
          id: 'inspect-goods:render',
          kind: 'generic_template',
          version: '',
          path: 'npqs_visual_sample_draw/inspect-goods/render.json',
        },
      ])

      // The task view of inspect_goods opens.
      const panel = await findTaskPanel()
      expect(textOf(panel)).toContain('inspect-goods')
      expect(trail()).toMatch(trailPattern(['npqs', 'npqs_visual_sample_draw', 'inspect_goods (inspect-goods)']))
    },
    UI,
  )
})

describe('AT-12: create a step template from the catalogue', () => {
  it(
    'AT-12: stamp between userform and api_call; Create step with AUTH_API_CALL writes the step, its row and the workflow',
    async () => {
      const { user, canvas, calls, files } = await openReviewTaskSpied()
      await addTaskNode(user, canvas, 'stamp')
      // Wire stamp between userform and api_call: delete e2, then userform → stamp → api_call.
      ;(edge(canvas, 'edge e2') as HTMLElement).focus()
      await user.keyboard('{Delete}')
      await selectNode(user, canvas, 'TASK userform')
      await user.type(await findField('Add edge to'), 'stamp')
      await user.click(within(inspector()).getByRole('button', { name: 'Add edge' }))
      await selectNode(user, canvas, 'TASK stamp')
      await user.type(await findField('Add edge to'), 'api_call')
      await user.click(within(inspector()).getByRole('button', { name: 'Add edge' }))
      expect(calls).toHaveLength(0)

      await selectNode(user, canvas, 'TASK stamp')
      expect(within(inspector()).queryByRole('button', { name: 'Create task' })).toBeNull()
      const dialog = await openCreateDialog(user, 'Create step')
      await setDialogField(user, dialog, 'Task type', 'AUTH_API_CALL')
      await setDialogField(user, dialog, 'Step id', 'npqs-visual-sample-draw--stamp')
      await setDialogField(user, dialog, 'Output namespace', 'stamp')
      await user.click(within(dialog).getByRole('button', { name: 'Create' }))

      await waitFor(() => expect(calls).toHaveLength(1))
      const change = calls[0]
      const STEP = 'npqs/npqs_visual_sample_draw/stamp.json'
      const paths = writtenPaths(change)
      for (const p of [STEP, MANIFEST, REVIEW_WF]) expect(paths).toContain(p)
      for (const p of paths) expect([STEP, MANIFEST, REVIEW_WF, REVIEW_LAYOUT]).toContain(p)

      const step = JSON.parse(writtenText(change, STEP)) as Record<string, unknown>
      expect(step).toEqual({
        id: 'npqs-visual-sample-draw--stamp',
        task_type: 'AUTH_API_CALL',
        output_namespace: 'stamp',
        plugin_properties: { service_id: 'tnsw', path: '/api/v1/callbacks/{callbackToken}' },
      })

      const manifest = JSON.parse(writtenText(change, MANIFEST)) as { artifacts: Row[] }
      const before = (JSON.parse(files[MANIFEST]) as { artifacts: Row[] }).artifacts
      expect(manifest.artifacts.slice(0, before.length)).toEqual(before)
      expect(manifest.artifacts.slice(before.length)).toEqual([
        {
          id: 'npqs-visual-sample-draw--stamp',
          kind: 'subtask_template',
          version: '',
          path: 'npqs_visual_sample_draw/stamp.json',
        },
      ])

      const workflow = JSON.parse(writtenText(change, REVIEW_WF)) as {
        nodes: Record<string, unknown>[]
        edges: { source_id: string; target_id: string }[]
      }
      expect(workflow.nodes.find((n) => n.id === 'stamp')).toEqual({
        id: 'stamp',
        type: 'TASK',
        task_template_id: 'npqs-visual-sample-draw--stamp',
      })
      expect(workflow.edges.map((e) => `${e.source_id}>${e.target_id}`).sort()).toEqual(
        ['api_call>end', 'stamp>api_call', 'start>userform', 'userform>stamp'].sort(),
      )

      // The step editor shows the new step.
      const form = await findEditor('Step template', 'npqs-visual-sample-draw--stamp')
      expect(topField(form, 'task_type').value).toBe('AUTH_API_CALL')
      expect(topField(form, 'output_namespace').value).toBe('stamp')
    },
    UI,
  )
})

describe('AT-N5: creating never duplicates an id', () => {
  it(
    'AT-N5: task id npqs-visual-sample-draw--review is refused naming task_template.json; nothing is written',
    async () => {
      const { user, calls, store, files, canvas } = await macroWithInspectGoods()
      const dialog = await openCreateDialog(user, 'Create task')
      await setDialogField(user, dialog, 'Task id', 'npqs-visual-sample-draw--review')
      await user.click(within(dialog).getByRole('button', { name: 'Create' }))

      await waitFor(() => expect(textOf(document.body)).toContain('npqs/npqs_visual_sample_draw/task_template.json'))
      await settle()
      expect(calls).toHaveLength(0)
      expect(store.files()).toEqual(files)
      // The pending node is still there, unsaved.
      expect(drawnNodes(canvas).map((n) => n.getAttribute('aria-label'))).toContain('TASK inspect_goods')
    },
    UI,
  )
})

describe('Decision: createActionFor decides the button', () => {
  it(
    'Decision: a resolving TASK node offers neither "Create task" nor "Create step"',
    async () => {
      const { user, canvas } = await openEditable('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
      await selectNode(user, canvas, 'TASK review_application')
      await findField('Node id')
      expect(within(inspector()).queryByRole('button', { name: 'Create task' })).toBeNull()
      expect(within(inspector()).queryByRole('button', { name: 'Create step' })).toBeNull()
    },
    UI,
  )
})
