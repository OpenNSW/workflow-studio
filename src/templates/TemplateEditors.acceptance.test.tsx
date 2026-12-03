// Acceptance tests for #6 (edit task templates and render configs), ui layer: the app over a memory store wrapped by
// spyStore, which records every applyChange; only the StudioClient is faked. The UI contract these cases drive is
// listed at the top of src/test/acceptance/templateApp.tsx.
// Fixtures: test/fixtures/acceptance/workspace-npqs, workspace-tnsw-npqs, workspace-npqs-apply and workspace-trade-split
// (see SOURCES.md in each); some cases edit a file in the store first (noted per case).
import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { findCanvas, node, openWorkflow, textOf, waitForNodes } from '@/test/acceptance/canvasApp'
import { fixtureFiles, prettierJson } from '@/test/acceptance/fixtureFiles'
import { writtenPaths, writtenText } from '@/test/acceptance/editorApp'
import {
  alertsText,
  choosePreviewState,
  commitText,
  datalistValues,
  fieldIn,
  findPreview,
  handleGroup,
  isOn,
  isReadOnly,
  markedRequired,
  openApplyTask,
  openRenderConfigEditor,
  openReviewTaskSpied,
  openSpied,
  openStepEditor,
  openTaskTemplateEditor,
  pluginField,
  resetApp,
  previewKeys,
  previewSection,
  saveButton,
  sectionGroup,
  settle,
  showsUnsaved,
  stateGroup,
  toggleControl,
  topField,
} from '@/test/acceptance/templateApp'
import { findStepSection, findTaskPanel } from '@/test/acceptance/drilldownApp'
import { turnOnEdit } from '@/test/acceptance/editMode'

const TEMPLATE = 'npqs/npqs_visual_sample_draw/task_template.json'
const RENDER = 'npqs/npqs_visual_sample_draw/render.json'
const TRANSFORM = 'tnsw/trade/3-prepare_split_items/transform.json'
const TASK_ID = 'npqs-visual-sample-draw--review'
const RENDER_ID = 'npqs-visual-sample-draw--review:render'
const NOTIFY_ID = 'npqs-sample-draw--notify-decision'
const OFFICER_REVIEW_ID = 'npqs-visual-sample-draw--officer-review'
const UI = 30_000

/** Buttons named `name` inside `container`. */
const buttonsNamed = (container: HTMLElement, name: string) => within(container).queryAllByRole('button', { name })

describe('AT-2: pickers offer the right kind, same bundle', () => {
  it(
    'AT-2: workflow_id lists the two npqs workflows; render_config_id lists only the npqs render config',
    async () => {
      const { user, panel } = await openReviewTaskSpied('workspace-tnsw-npqs')
      const form = await openTaskTemplateEditor(user, panel, TASK_ID)

      expect(datalistValues(topField(form, 'workflow_id'))).toEqual([
        'npqs_visual_sample_draw',
        'npqs-visual-sample-draw--review-workflow',
      ])
      const renders = datalistValues(topField(form, 'render_config_id'))
      expect(renders).toEqual([RENDER_ID])
      // Nothing from bundle tnsw, and no form or markdown template.
      for (const v of [...renders, ...datalistValues(topField(form, 'workflow_id'))]) {
        expect(v).not.toBe('npqs-visual-sample-draw-at-site')
        expect(v).not.toMatch(/form$|submission-view$/)
      }
    },
    UI,
  )
})

describe('AT-3: step editor generated from the descriptor', () => {
  it(
    'AT-3: api_call’s editor shows AUTH_API_CALL, notifyresult and the descriptor’s five fields with marks and values',
    async () => {
      const { user, canvas } = await openReviewTaskSpied()
      const form = await openStepEditor(user, canvas, 'TASK api_call', NOTIFY_ID)

      expect(topField(form, 'task_type').value).toBe('AUTH_API_CALL')
      expect(topField(form, 'output_namespace').value).toBe('notifyresult')

      const props = within(form).getByRole('group', { name: 'plugin_properties' })
      const serviceId = pluginField(props, 'service_id')
      const path = pluginField(props, 'path')
      const method = pluginField(props, 'method')
      const resultField = pluginField(props, 'result_field')
      expect(serviceId.value).toBe('tnsw')
      expect(path.value).toBe('/api/v1/callbacks/{callbackToken}')
      expect(markedRequired(serviceId)).toBe(true)
      expect(markedRequired(path)).toBe(true)
      expect(method.value).toBe('')
      expect(resultField.value).toBe('')
      expect(markedRequired(method)).toBe(false)
      expect(markedRequired(resultField)).toBe(false)
      // `default` is shown, never written.
      expect(textOf(props)).toMatch(/default:?\s*POST/)
      const retain = toggleControl(props, 'retain_state')
      expect(isOn(retain)).toBe(false)
    },
    UI,
  )
})

describe('AT-5: an opaque plugin is edited as JSON', () => {
  it(
    'AT-5: a new mappings key saves at the end with every other entry byte-identical; invalid JSON is refused with its line',
    async () => {
      const { user, store, calls, files } = await openSpied('workspace-trade-split', 'tnsw')
      const canvas = await openWorkflow(user, 'trade-prepare-split-items-flow')
      await waitForNodes(canvas, 'TASK build_split_items')
      const form = await openStepEditor(user, canvas, 'TASK build_split_items', 'trade-prepare-split-items--transform')
      expect(textOf(form)).toMatch(/opaque plugin/i)
      const json = within(form).getByRole('textbox', { name: 'plugin_properties' })

      const original = JSON.parse(files[TRANSFORM]) as {
        plugin_properties: { mappings: Record<string, string[]>; replaces: Record<string, string[]> }
      }
      const props = structuredClone(original.plugin_properties)
      props.mappings['0902.30.99'] = ['customs-workflow']
      await commitText(user, json, JSON.stringify(props, null, 2))
      await user.click(saveButton())
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(writtenPaths(calls[0])).toEqual([TRANSFORM])
      const first = writtenText(calls[0], TRANSFORM)

      const saved = JSON.parse(first) as typeof original
      const keys = Object.keys(original.plugin_properties.mappings)
      expect(Object.keys(saved.plugin_properties.mappings)).toEqual([...keys, '0902.30.99'])
      expect(saved.plugin_properties.mappings['0902.30.99']).toEqual(['customs-workflow'])
      expect(saved.plugin_properties.replaces).toEqual(original.plugin_properties.replaces)
      // Every existing entry is byte-identical: the file up to the last entry's closing bracket is unchanged.
      const before = files[TRANSFORM].split('\n')
      const lastClose = before.findIndex((l, i) => l === '      ]' && before[i + 1] === '    },')
      expect(lastClose).toBeGreaterThan(0)
      const after = first.split('\n')
      expect(after.slice(0, lastClose)).toEqual(before.slice(0, lastClose))
      expect(after[lastClose]).toBe('      ],')
      expect(after.slice(lastClose + 1).join('\n')).toMatch(/^\s+"0902\.30\.99":/)

      // Invalid JSON: refused with the parse error and its line; the file keeps the first save's content. The form is
      // disabled while the first save is still finishing.
      await waitFor(() => expect(json).toBeEnabled())
      await commitText(user, json, '{"mappings": ')
      await waitFor(() => expect(textOf(form)).toMatch(/line 1, column \d+/))
      await user.click(saveButton())
      await settle()
      expect(calls).toHaveLength(1)
      expect(`${alertsText()} ${textOf(form)}`).toMatch(/line 1, column \d+/)
      expect(store.files()[TRANSFORM]).toBe(first)
    },
    UI,
  )
})

describe('AT-8: preview by state', () => {
  it(
    'AT-8: PENDING_USER shows Officer Review then Submitted Application with the form; QUEUED_EXTERNALLY all three, no button',
    async () => {
      const { user, panel, calls } = await openReviewTaskSpied()
      await openRenderConfigEditor(user, panel, RENDER_ID)
      const preview = await findPreview()

      await choosePreviewState(user, preview, 'PENDING_USER')
      await waitFor(() => expect(previewKeys(preview)).toEqual(['review_form', 'submission_view']))
      const review = previewSection(preview, 'review_form')
      expect(textOf(review)).toContain('Officer Review')
      expect(textOf(previewSection(preview, 'submission_view'))).toContain('Submitted Application')
      expect(textOf(preview)).not.toContain('Review Status')
      expect(buttonsNamed(review, 'Submit Review')).toHaveLength(1)

      // The form is drawn by JSON Forms, loaded lazily.
      const sample = await within(review).findByLabelText(/^Assigned Sample Number/, undefined, { timeout: 10_000 })
      const date = within(review).getByLabelText(/^Date Sample Drawn/)
      const observations = within(review).getByLabelText(/^Sample Collection Observations/)
      expect(isReadOnly(sample)).toBe(true)
      expect(markedRequired(date)).toBe(true)
      expect(isReadOnly(date)).toBe(false)
      expect(markedRequired(observations)).toBe(false)

      await choosePreviewState(user, preview, 'QUEUED_EXTERNALLY')
      await waitFor(() => expect(previewKeys(preview)).toEqual(['review_form', 'status_message', 'submission_view']))
      expect(textOf(previewSection(preview, 'status_message'))).toContain('Review Status')
      expect(buttonsNamed(preview, 'Submit Review')).toHaveLength(0)
      expect(calls).toHaveLength(0)
    },
    UI,
  )
})

describe('AT-9: preview of drafts and data-dependent sections', () => {
  it(
    'AT-9: PENDING_USER shows submission_form with both buttons and assessment_outcome marked as needing reviewerform',
    async () => {
      const { user } = await openSpied('workspace-npqs-apply', 'tnsw')
      const panel = await openApplyTask(user)
      await openRenderConfigEditor(user, panel, 'npqs-apply-phyto-cert:render')
      const preview = await findPreview()
      await choosePreviewState(user, preview, 'PENDING_USER')

      await waitFor(() => expect(previewKeys(preview)).toEqual(['assessment_outcome', 'submission_form']))
      const submission = previewSection(preview, 'submission_form')
      expect(buttonsNamed(submission, 'Save as Draft')).toHaveLength(1)
      expect(buttonsNamed(submission, 'Submit Application')).toHaveLength(1)
      expect(textOf(submission)).not.toMatch(/\bneeds\b/i)
      const assessment = previewSection(preview, 'assessment_outcome')
      expect(textOf(assessment)).toMatch(/needs\W{0,3}(data\s*key\W{0,3})?reviewerform/i)
      expect(previewKeys(preview)).not.toContain('status_awaiting')
      expect(previewKeys(preview)).not.toContain('review_history')
    },
    UI,
  )
})

describe('AT-10: the preview follows unsaved edits', () => {
  it(
    'AT-10: removing PENDING_USER’s submit action removes Officer Review’s button at once, without saving',
    async () => {
      const { user, panel, calls } = await openReviewTaskSpied()
      const form = await openRenderConfigEditor(user, panel, RENDER_ID)
      const preview = await findPreview()
      await choosePreviewState(user, preview, 'PENDING_USER')
      await waitFor(() => expect(buttonsNamed(previewSection(preview, 'review_form'), 'Submit Review')).toHaveLength(1))

      const pending = stateGroup(form, 'PENDING_USER')
      await user.click(within(pending).getByRole('button', { name: 'Remove actions 1' }))

      await waitFor(() => expect(buttonsNamed(previewSection(preview, 'review_form'), 'Submit Review')).toHaveLength(0))
      expect(previewKeys(preview)).toEqual(['review_form', 'submission_view'])
      expect(showsUnsaved()).toBe(true)
      expect(calls).toHaveLength(0)
    },
    UI,
  )
})

describe('AT-N2: no save of a template core would refuse to parse', () => {
  it(
    'AT-N2: an empty role, then a draft without output_namespace: both saves refused naming the field; no applyChange',
    async () => {
      const first = await openReviewTaskSpied()
      const taskForm = await openTaskTemplateEditor(first.user, first.panel, TASK_ID)
      await first.user.click(within(taskForm).getByRole('button', { name: 'Add to read.roles' }))
      expect(fieldIn(taskForm, 'read.roles 2').value).toBe('')
      await first.user.click(saveButton())
      await waitFor(() => expect(alertsText()).toMatch(/roles/))
      await settle()
      expect(first.calls).toHaveLength(0)
      expect(first.store.files()).toEqual(first.files)
      resetApp()

      const second = await openReviewTaskSpied()
      const stepForm = await openStepEditor(second.user, second.canvas, 'TASK userform', OFFICER_REVIEW_ID)
      await commitText(second.user, topField(stepForm, 'draft.command'), 'save_as_draft')
      await commitText(second.user, topField(stepForm, 'output_namespace'), '')
      await second.user.click(saveButton())
      await waitFor(() => expect(alertsText()).toMatch(/output_namespace/))
      await settle()
      expect(second.calls).toHaveLength(0)
      expect(second.store.files()).toEqual(second.files)
    },
    UI,
  )
})

describe('AT-N3: an outside change is not overwritten', () => {
  it(
    'AT-N3: render.json changes in the store; Save is refused with a conflict, the file keeps the outside change, edits stay',
    async () => {
      const { user, panel, store, files } = await openReviewTaskSpied()
      const form = await openRenderConfigEditor(user, panel, RENDER_ID)
      await commitText(user, topField(form, 'title'), 'Edited title')
      await waitFor(() => expect(showsUnsaved()).toBe(true))

      const outside = files[RENDER].replace('"Officer Review"', '"Changed on disk"')
      store.setFile(RENDER, outside)
      await user.click(saveButton())

      await waitFor(() =>
        expect(textOf(document.body)).toMatch(/changed (outside the studio|since this editor opened it)/),
      )
      expect(textOf(document.body)).toContain(RENDER)
      expect(store.files()[RENDER]).toBe(outside)
      expect(store.changes()).toHaveLength(0)
      expect(topField(form, 'title').value).toBe('Edited title')
      expect(showsUnsaved()).toBe(true)
    },
    UI,
  )
})

describe('AT-N4: a save without changes writes nothing', () => {
  it(
    'AT-N4: in each of the three editors a field changed and changed back, then saved: applyChange is never called',
    async () => {
      // Task template: claimable off, then on again.
      let app = await openReviewTaskSpied()
      const taskForm = await openTaskTemplateEditor(app.user, app.panel, TASK_ID)
      const claimable = toggleControl(taskForm, 'claimable')
      expect(isOn(claimable)).toBe(true)
      await app.user.click(claimable)
      await waitFor(() => expect(isOn(toggleControl(taskForm, 'claimable'))).toBe(false))
      await app.user.click(toggleControl(taskForm, 'claimable'))
      await waitFor(() => expect(isOn(toggleControl(taskForm, 'claimable'))).toBe(true))
      expect(showsUnsaved()).toBe(false)
      await app.user.click(saveButton())
      await settle()
      expect(app.calls).toHaveLength(0)
      resetApp()

      // Step template: output_namespace changed and back.
      app = await openReviewTaskSpied()
      const stepForm = await openStepEditor(app.user, app.canvas, 'TASK api_call', NOTIFY_ID)
      await commitText(app.user, topField(stepForm, 'output_namespace'), 'other')
      await waitFor(() => expect(showsUnsaved()).toBe(true))
      await commitText(app.user, topField(stepForm, 'output_namespace'), 'notifyresult')
      await waitFor(() => expect(showsUnsaved()).toBe(false))
      await app.user.click(saveButton())
      await settle()
      expect(app.calls).toHaveLength(0)
      resetApp()

      // Render config: title changed and back.
      app = await openReviewTaskSpied()
      const renderForm = await openRenderConfigEditor(app.user, app.panel, RENDER_ID)
      const title = topField(renderForm, 'title').value
      await commitText(app.user, topField(renderForm, 'title'), 'Another title')
      await waitFor(() => expect(showsUnsaved()).toBe(true))
      await commitText(app.user, topField(renderForm, 'title'), title)
      await waitFor(() => expect(showsUnsaved()).toBe(false))
      await app.user.click(saveButton())
      await settle()
      expect(app.calls).toHaveLength(0)
      expect(app.store.files()).toEqual(app.files)
    },
    UI,
  )
})

describe('AT-D1: a template that breaks a core parse rule opens, shows the problem, and saves once fixed', () => {
  it(
    'AT-D1: roles ["officer", ""]: problem at /read/roles/1 in the task panel and editor; save refused; fixed, it saves',
    async () => {
      // Edit: task_template.json's read.roles gets an empty second entry.
      const broken = (files: Record<string, string>) => {
        files[TEMPLATE] = files[TEMPLATE].replace('"officer"\n', '"officer",\n      ""\n')
      }
      const { user, panel, calls, store, files } = await openReviewTaskSpied('workspace-npqs', broken)
      expect((JSON.parse(files[TEMPLATE]) as { read: { roles: string[] } }).read.roles).toEqual(['officer', ''])

      const template = within(panel).getByRole('region', { name: 'Task template' })
      expect(textOf(template)).toContain('/read/roles/1')

      let form = await openTaskTemplateEditor(user, panel, TASK_ID)
      expect(textOf(form)).toContain('/read/roles/1')
      await user.click(saveButton())
      await waitFor(() => expect(alertsText()).toMatch(/roles/))
      await settle()
      expect(calls).toHaveLength(0)

      // The refused save ends before the next edit: wait for the editable form (fieldset enabled) and act on it.
      form = await waitFor(() => {
        const current = screen.getByRole('form', { name: `Task template ${TASK_ID}` })
        expect(current.querySelector('fieldset')).not.toBeNull()
        expect(current.querySelector('fieldset:disabled')).toBeNull()
        return current
      })
      await waitFor(() => expect(within(form).getByRole('button', { name: 'Remove read.roles 2' })).toBeEnabled())
      await user.click(within(form).getByRole('button', { name: 'Remove read.roles 2' }))
      await waitFor(() => expect(textOf(form)).not.toContain('/read/roles/1'))
      await user.click(saveButton())
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(writtenPaths(calls[0])).toEqual([TEMPLATE])
      const saved = JSON.parse(writtenText(calls[0], TEMPLATE)) as Record<string, unknown>
      const original = JSON.parse(files[TEMPLATE]) as { read: { roles: string[] } }
      expect(saved).toEqual({ ...original, read: { ...original.read, roles: ['officer'] } })
      expect(Object.keys(saved)).toEqual(Object.keys(original))
      expect(store.files()[TEMPLATE]).toBe(writtenText(calls[0], TEMPLATE))
    },
    UI,
  )
})

describe('Decision: a new section copies its sibling sections’ layout', () => {
  it(
    'Decision: adding section notes to a Prettier-clean render.json writes it broken like its siblings, other lines kept',
    async () => {
      // Edit: render.json is replaced by its Prettier-clean form (studio .prettierrc, print width 120), so only the
      // new member's lines may differ.
      const clean = await prettierJson(fixtureFiles('workspace-npqs')[RENDER])
      const { user, panel, calls } = await openReviewTaskSpied('workspace-npqs', (files) => {
        files[RENDER] = clean
      })
      const form = await openRenderConfigEditor(user, panel, RENDER_ID)
      await user.type(topField(form, 'New section key'), 'notes')
      await user.click(within(form).getByRole('button', { name: 'Add section' }))
      const notes = sectionGroup(form, 'notes')
      await commitText(user, fieldIn(notes, 'templateId'), 'npqs-sample-draw--submission-view')
      await commitText(user, fieldIn(notes, 'projector'), 'MARKDOWN')
      await user.click(saveButton())
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(writtenPaths(calls[0])).toEqual([RENDER])
      const text = writtenText(calls[0], RENDER)

      const value = JSON.parse(text) as { sections: Record<string, unknown> }
      expect(Object.keys(value.sections)).toEqual(['submission_view', 'review_form', 'status_message', 'notes'])
      expect(value.sections.notes).toEqual({ templateId: 'npqs-sample-draw--submission-view', projector: 'MARKDOWN' })
      // Broken like its siblings, which all are.
      expect(text).toMatch(/\n {4}"notes": \{\n {6}"/)
      // Everything before the last old section's closing brace, and everything from "states" on, is unchanged.
      const before = clean.split('\n')
      const after = text.split('\n')
      const statesAt = before.indexOf('  "states": {')
      const closeAt = statesAt - 2
      expect(before[closeAt]).toBe('    }')
      expect(after.slice(0, closeAt)).toEqual(before.slice(0, closeAt))
      expect(after[closeAt]).toBe('    },')
      expect(text.endsWith(before.slice(statesAt).join('\n'))).toBe(true)
    },
    UI,
  )
})

describe('Spec: entry points', () => {
  it(
    'Spec: the task panel offers "Edit task template" and "Edit render config"; the step inspector "Edit step template"',
    async () => {
      const { user, canvas } = await openReviewTaskSpied()
      // The entry points are edit mode's.
      turnOnEdit()
      const panel = await findTaskPanel()
      expect(
        within(within(panel).getByRole('region', { name: 'Task template' })).getByRole('button', {
          name: 'Edit task template',
        }),
      ).toBeInTheDocument()
      expect(
        within(within(panel).getByRole('region', { name: 'Render config' })).getByRole('button', {
          name: 'Edit render config',
        }),
      ).toBeInTheDocument()
      await user.click(node(canvas, 'TASK userform'))
      const step = await findStepSection()
      expect(within(step).getByRole('button', { name: 'Edit step template' })).toBeInTheDocument()
      expect(await findCanvas()).toBe(canvas)
      expect(screen.queryByRole('form')).toBeNull()
    },
    UI,
  )
})

describe('Spec: the render config editor shows each section’s fields and handles', () => {
  it(
    'Spec: Handle 1 of Section review_form holds submit, Submit Review and primary_action; the top-level title is its own field',
    async () => {
      const { user, panel } = await openReviewTaskSpied()
      const form = await openRenderConfigEditor(user, panel, RENDER_ID)
      const handle = handleGroup(sectionGroup(form, 'review_form'), 1)
      expect(fieldIn(handle, 'command').value).toBe('submit')
      expect(fieldIn(handle, 'label').value).toBe('Submit Review')
      expect(fieldIn(handle, 'element').value).toBe('primary_action')
      expect(fieldIn(sectionGroup(form, 'status_message'), 'projector').value).toBe('MARKDOWN')
      expect(topField(form, 'title').value).toBe('NPQS Draw Sample (Visual Inspection)')
    },
    UI,
  )
})
