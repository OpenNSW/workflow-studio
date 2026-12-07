// Acceptance tests for #6 (edit task templates and render configs), server layer: the app rendered over the real local
// file API, which serves a temp copy of the fixture; edits are made in the editors and saved, then the files on disk
// are compared. The UI contract these cases drive is listed at the top of templateApp.tsx.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), copied to a temp directory per test. AT-6
// first replaces render.json in the copy with its Prettier-clean form (see that case).
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { waitFor, within } from '@testing-library/react'
import { node } from './canvasApp'
import { findStepSection, openReviewTask } from './drilldownApp'
import { pressSave } from './editorApp'
import { turnOnEdit } from './editMode'
import { changedLines, fixtureFiles, prettierJson } from './fixtureFiles'
import { copyFixtureWorkspace, listFiles, makeTempHome, readText, startApi, writeFiles } from './localApi'
import {
  commitText,
  fieldIn,
  findEditor,
  handleGroup,
  isOn,
  openRenderConfigEditor,
  openTaskTemplateEditor,
  pluginField,
  renderLocalApp,
  saveButton,
  sectionGroup,
  toggleControl,
} from './templateApp'

const TEMPLATE = 'npqs/npqs_visual_sample_draw/task_template.json'
const RENDER = 'npqs/npqs_visual_sample_draw/render.json'
const NOTIFY = 'npqs/npqs_sample_draw/notify_decision.json'
const UI = 30_000

let home: string
let cleanup: () => void

beforeEach(() => {
  ;({ home, cleanup } = makeTempHome())
})
afterEach(() => cleanup())

/** Copies workspace-npqs (optionally with some files replaced), renders the app over the local API and opens the task. */
async function openReviewOnDisk(replace: Record<string, string> = {}) {
  const { root, files } = copyFixtureWorkspace(home)
  writeFiles(root, replace)
  const before = { ...files, ...replace }
  const listed = listFiles(root)
  const api = startApi(home)
  const user = await renderLocalApp(api, root, 'npqs')
  const { panel, canvas } = await openReviewTask(user)
  return { root, before, listed, user, panel, canvas }
}

/** Waits until `path` under `root` differs from `text`, and returns its new text. */
async function changedOnDisk(root: string, path: string, text: string): Promise<string> {
  await waitFor(() => expect(readText(join(root, path))).not.toBe(text), { timeout: 10_000 })
  return readText(join(root, path))
}

/** Every file other than `path` is byte-identical, and no file was added or removed. */
function onlyChanged(root: string, path: string, before: Record<string, string>, listed: string[]): void {
  expect(listFiles(root)).toEqual(listed)
  for (const p of Object.keys(before)) if (p !== path) expect(readText(join(root, p)), p).toBe(before[p])
}

describe('AT-1: edit a task template', () => {
  it(
    'AT-1: claimable false and role supervisor after officer: only task_template.json, only those lines',
    async () => {
      const { root, before, listed, user, panel } = await openReviewOnDisk()
      const form = await openTaskTemplateEditor(user, panel, 'npqs-visual-sample-draw--review')

      await user.click(toggleControl(form, 'claimable'))
      await waitFor(() => expect(isOn(toggleControl(form, 'claimable'))).toBe(false))
      await user.click(within(form).getByRole('button', { name: 'Add to read.roles' }))
      await commitText(user, fieldIn(form, 'read.roles 2'), 'supervisor')
      await pressSave(user)

      const after = await changedOnDisk(root, TEMPLATE, before[TEMPLATE])
      onlyChanged(root, TEMPLATE, before, listed)
      const original = JSON.parse(before[TEMPLATE]) as Record<string, unknown> & { read: Record<string, unknown> }
      const saved = JSON.parse(after) as Record<string, unknown>
      expect(saved).toEqual({
        ...original,
        claimable: false,
        read: { ...original.read, roles: ['officer', 'supervisor'] },
      })
      expect(Object.keys(saved)).toEqual(Object.keys(original))

      // The line diff touches only the claimable line and the read.roles array lines.
      const a = before[TEMPLATE].split('\n')
      const b = after.split('\n')
      const claimAt = a.indexOf('  "claimable": true,')
      const rolesAt = a.indexOf('    "roles": [')
      const rolesEnd = a.indexOf('    ]', rolesAt)
      expect([claimAt, rolesAt, rolesEnd].every((i) => i > 0)).toBe(true)
      expect(b.slice(0, claimAt)).toEqual(a.slice(0, claimAt))
      expect(b[claimAt]).toBe('  "claimable": false,')
      expect(b.slice(claimAt + 1, rolesAt)).toEqual(a.slice(claimAt + 1, rolesAt))
      const tail = a.slice(rolesEnd + 1)
      expect(b.slice(b.length - tail.length)).toEqual(tail)
      const rolesLines = b.slice(rolesAt, b.length - tail.length).join('\n')
      expect(rolesLines).toMatch(/^ {4}"roles": \[/)
      expect(rolesLines).toMatch(/"officer",\s*"supervisor"\s*\]$/)
    },
    UI,
  )
})

describe('AT-4: one plugin field edit changes one line', () => {
  it(
    'AT-4: api_call’s path set to …/v2 and saved: only notify_decision.json, one changed line',
    async () => {
      const { root, before, listed, user, canvas } = await openReviewOnDisk()
      turnOnEdit()
      await user.click(node(canvas, 'TASK api_call'))
      const section = await findStepSection()
      await user.click(await within(section).findByRole('button', { name: 'Edit step template' }))
      const form = await findEditor('Step template', 'npqs-sample-draw--notify-decision')
      const props = within(form).getByRole('group', { name: 'plugin_properties' })
      await commitText(user, pluginField(props, 'path'), '/api/v1/callbacks/{callbackToken}/v2')
      await user.click(saveButton())

      const after = await changedOnDisk(root, NOTIFY, before[NOTIFY])
      onlyChanged(root, NOTIFY, before, listed)
      expect(changedLines(before[NOTIFY], after)).toBe(1)
      expect(after).toBe(
        before[NOTIFY].replace(
          '"path": "/api/v1/callbacks/{callbackToken}"',
          '"path": "/api/v1/callbacks/{callbackToken}/v2"',
        ),
      )
    },
    UI,
  )
})

describe('AT-6: edit a render config section', () => {
  it(
    'AT-6: review_form’s handle label Submit Review → Record Sample: only render.json, one changed line',
    async () => {
      // The fixture's render.json is not Prettier-clean (single-item arrays written broken), and the one-line rule is
      // for a Prettier-clean file (spec, Constraints), so the copy holds its Prettier-clean form (studio .prettierrc,
      // print width 120).
      const clean = await prettierJson(fixtureFiles('workspace-npqs')[RENDER])
      const { root, before, listed, user, panel } = await openReviewOnDisk({ [RENDER]: clean })
      const form = await openRenderConfigEditor(user, panel, 'npqs-visual-sample-draw--review:render')

      const handle = handleGroup(sectionGroup(form, 'review_form'), 1)
      await commitText(user, fieldIn(handle, 'label'), 'Record Sample')
      await user.click(saveButton())

      const after = await changedOnDisk(root, RENDER, clean)
      onlyChanged(root, RENDER, before, listed)
      expect(changedLines(clean, after)).toBe(1)
      expect(after).toBe(clean.replace('"label": "Submit Review"', '"label": "Record Sample"'))
    },
    UI,
  )
})
