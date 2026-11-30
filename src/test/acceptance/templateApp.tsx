// Helpers for #6's template editor acceptance tests. They build on canvasApp.tsx and drilldownApp.ts: the app over a
// memory store holding a fixture (wrapped by spyStore, so every applyChange is recorded), or over the real local API.
//
// The UI contract these helpers drive (the design leaves labels to QA; "labels double as accessible names"):
// - Entry points (in #21a's shell): "Edit task template" and "Edit render config" in the Task tab (`<aside
//   aria-label="Task">`), in its "Task template" and "Render config" regions; "Edit step template" in the "Step
//   template" region of the Inspector, which the Selection tab shows once a step node is selected.
// - TemplateView: one `<form>` named "<Task template|Step template|Render config> <id>", a "Save" button, a
//   `role="status"` reading "Unsaved changes" while dirty, and refusals in `role="alert"`.
// - Fields are labelled by their member name (`type`, `workflow_id`, `claimable`, `task_type`, `output_namespace`,
//   `draft.command`, `title`, …). Pickers are inputs with a `list` attribute naming a `<datalist>`.
// - StringListField "<L>": a group named L, items labelled "<L> <n>" (1-based), buttons "Add to <L>" (appends an empty
//   item) and "Remove <L> <n>".
// - Step editor: declared plugin fields inside the group "plugin_properties", each labelled by its property name; an
//   opaque plugin's JSON is the textbox "plugin_properties".
// - Render config editor: each section is the group "Section <key>" (fields `key`, `templateId`, `projector`, `dataKey`,
//   `title`, …; each handle the group "Handle <n>" with `command`, `label`, `element`); each state the group
//   "State <NAME>" with the StringListField "actions"; "New section key" + "Add section".
// - Preview: the region "Preview", a native `<select>` labelled "Preview state", one `<article>` per visible section,
//   named by its key, holding its title, projector, its buttons and its form.
// - Create: the inspector's "Create task" / "Create step" button opens a dialog of that name, with "Task id" and
//   "Folder" (task) or "Task type", "Step id" and "Output namespace" (step), and a "Create" button.
import { expect } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import type { Change } from '@/domain/storage'
import type { MemoryStore } from '@/domain/memoryStore'
import {
  inspector,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
  type User,
} from './canvasApp'
import { findStepSection, findTaskPanel, openReviewTask } from './drilldownApp'
import { spyStore } from './spyStore'
import { isEditing, turnOnEdit } from './editMode'
import type { Api } from './localApi'

export type EditorKind = 'Task template' | 'Step template' | 'Render config'

export interface SpiedApp {
  user: User
  store: MemoryStore
  calls: Change[]
  /** The fixture's files as loaded, before any edit. */
  files: Record<string, string>
}

/** Loads `fixture` (optionally edited first), renders the app over a spying store and opens `bundle`. */
export async function openSpied(
  fixture: string,
  bundle: string,
  edit?: (files: Record<string, string>) => void,
): Promise<SpiedApp> {
  const { files, store: inner } = await loadFixture(fixture, edit)
  const { store, calls } = spyStore(inner)
  const { user } = await renderOpenedApp(store, bundle)
  return { user, store, calls, files: { ...files } }
}

/** From the bundle list of workspace-npqs (or a copy), opens the task view of `review_application`. */
export async function openReviewTaskSpied(
  fixture = 'workspace-npqs',
  edit?: (files: Record<string, string>) => void,
): Promise<SpiedApp & { panel: HTMLElement; canvas: HTMLElement }> {
  const app = await openSpied(fixture, 'npqs', edit)
  const { panel, canvas } = await openReviewTask(app.user)
  return { ...app, panel, canvas }
}

/** Renders the app over the real local API and opens the workspace at `root`. */
export async function renderLocalApp(api: Api, root: string, bundle: string): Promise<User> {
  const user = userEvent.setup()
  render(<App client={api.client} initialPath={root} />)
  await user.click(screen.getByRole('button', { name: 'Open workspace' }))
  expect(await screen.findByText(bundle, undefined, { timeout: 5000 })).toBeInTheDocument()
  return user
}

/**
 * Unmounts the app and resets the address and browser storage, so a second render in the same test starts at `/`
 * instead of restoring the first render's views from the URL hash.
 */
export function resetApp(): void {
  cleanup()
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
}

/**
 * The editor form of `kind` for artifact `id`, once the template screen shows it; then presses "Edit", since a template
 * screen opens read-only, and returns the editable form (the screen draws it anew for edit mode).
 */
export async function findEditor(kind: EditorKind, id: string): Promise<HTMLElement> {
  const name = `${kind} ${id}`
  await screen.findByRole('form', { name }, { timeout: 5000 })
  return waitFor(
    () => {
      turnOnEdit()
      expect(isEditing()).toBe(true)
      const form = screen.getByRole('form', { name })
      expect(form.querySelector('fieldset')).not.toBeNull()
      expect(form.querySelector('fieldset:disabled')).toBeNull()
      return form
    },
    { timeout: 3000 },
  )
}

/** Presses "Edit", then activates "Edit task template" in the task panel and returns the editor. */
export async function openTaskTemplateEditor(user: User, panel: HTMLElement, id: string): Promise<HTMLElement> {
  turnOnEdit()
  const region = within(panel).getByRole('region', { name: 'Task template' })
  await user.click(within(region).getByRole('button', { name: 'Edit task template' }))
  return findEditor('Task template', id)
}

/** Presses "Edit", then activates "Edit render config" in the task panel and returns the editor. */
export async function openRenderConfigEditor(user: User, panel: HTMLElement, id: string): Promise<HTMLElement> {
  turnOnEdit()
  const region = within(panel).getByRole('region', { name: 'Render config' })
  await user.click(within(region).getByRole('button', { name: 'Edit render config' }))
  return findEditor('Render config', id)
}

/** Presses "Edit", selects `nodeName` on the task-level canvas, then activates "Edit step template" and returns the editor. */
export async function openStepEditor(
  user: User,
  canvas: HTMLElement,
  nodeName: string,
  id: string,
): Promise<HTMLElement> {
  turnOnEdit()
  await user.click(node(canvas, nodeName))
  const section = await findStepSection()
  await waitFor(() => expect(textOf(section)).toContain(id))
  await user.click(within(section).getByRole('button', { name: 'Edit step template' }))
  return findEditor('Step template', id)
}

/** From the bundle list of workspace-npqs-apply: opens workflow npqs-apply-phyto-cert, then its task via "Used by". */
export async function openApplyTask(user: User): Promise<HTMLElement> {
  // A task-level workflow: workflowButton expands the collapsed "Task workflows" group first.
  const canvas = await openWorkflow(user, 'npqs-apply-phyto-cert')
  await waitForNodes(canvas, 'START start')
  await user.click(await within(inspector()).findByRole('button', { name: /^Open task\b/ }, { timeout: 3000 }))
  return findTaskPanel()
}

/** The section groups ("Section <key>") of a render config editor. */
function sectionGroups(form: HTMLElement): HTMLElement[] {
  return within(form).queryAllByRole('group', { name: /^Section / })
}

/**
 * The field labelled exactly `label` in the editor, outside any section group and outside the preview (so a render
 * config's top-level `title` is not a section's `title`).
 */
export function topField<T extends HTMLElement = HTMLInputElement>(form: HTMLElement, label: string): T {
  const outside = [...sectionGroups(form), ...within(form).queryAllByRole('region', { name: 'Preview' })]
  const matches = within(form)
    .getAllByLabelText(label, { exact: true })
    .filter((el) => !outside.some((g) => g.contains(el)))
  expect(matches, `one top-level field "${label}"`).toHaveLength(1)
  return matches[0] as T
}

export function sectionGroup(form: HTMLElement, key: string): HTMLElement {
  return within(form).getByRole('group', { name: `Section ${key}` })
}

export function handleGroup(section: HTMLElement, n: number): HTMLElement {
  return within(section).getByRole('group', { name: `Handle ${n}` })
}

export function stateGroup(form: HTMLElement, state: string): HTMLElement {
  return within(form).getByRole('group', { name: `State ${state}` })
}

/** The field labelled exactly `label` inside `container`. */
export function fieldIn<T extends HTMLElement = HTMLInputElement>(container: HTMLElement, label: string): T {
  return within(container).getByLabelText<T>(label, { exact: true })
}

/**
 * A descriptor-driven plugin field by property name, allowing a required mark after it ("service_id *",
 * "service_id (required)").
 */
export function pluginField<T extends HTMLElement = HTMLInputElement>(group: HTMLElement, name: string): T {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return within(group).getByLabelText<T>(new RegExp(`^${esc}(?![\\w.-])`))
}

/**
 * Replaces a field's text and commits it: Enter for an input (a CommitField commits on Enter), Tab for a textarea.
 * The text is pasted, so `{` and `[` are typed literally.
 */
export async function commitText(user: User, el: HTMLElement, text: string): Promise<void> {
  await user.clear(el)
  if (text !== '') {
    el.focus()
    await user.paste(text)
  }
  if (el instanceof HTMLTextAreaElement) await user.tab()
  else await user.keyboard('{Enter}')
}

/** A boolean control (switch or checkbox) named `name` inside `container`. */
export function toggleControl(container: HTMLElement, name: string): HTMLElement {
  const asSwitch = within(container).queryByRole('switch', { name })
  return asSwitch ?? within(container).getByRole('checkbox', { name })
}

export function isOn(control: HTMLElement): boolean {
  if (control instanceof HTMLInputElement) return control.checked
  return control.getAttribute('aria-checked') === 'true' || control.getAttribute('data-state') === 'checked'
}

/** The option values of a picker's `<datalist>`, in order. */
export function datalistValues(input: HTMLElement): string[] {
  const id = input.getAttribute('list')
  expect(id, `a datalist on ${input.getAttribute('aria-label') ?? input.id}`).toBeTruthy()
  const list = document.getElementById(id!)
  expect(list, `datalist #${id}`).not.toBeNull()
  return [...list!.querySelectorAll('option')].map((o) => o.getAttribute('value') ?? o.textContent ?? '')
}

/** The template view's Save button. */
export function saveButton(): HTMLElement {
  return screen.getByRole('button', { name: 'Save' })
}

/** True while a `role="status"` reads "Unsaved changes". */
export function showsUnsaved(): boolean {
  return screen.queryAllByRole('status').some((s) => /unsaved changes/i.test(s.textContent ?? ''))
}

/** The text of every `role="alert"` on the page, joined. */
export function alertsText(): string {
  return screen
    .queryAllByRole('alert')
    .map((a) => textOf(a))
    .join(' | ')
}

/** Lets pending saves and effects run, for cases that check that nothing was written. */
export async function settle(ms = 250): Promise<void> {
  await act(() => new Promise<void>((r) => setTimeout(r, ms)))
}

/** True when the input is marked required: the attribute, `aria-required`, or a `*` / "required" in its label. */
export function markedRequired(input: HTMLElement): boolean {
  if (input instanceof HTMLInputElement && input.required) return true
  if (input.getAttribute('aria-required') === 'true') return true
  const labels =
    input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement ? [...(input.labels ?? [])] : []
  return labels.some((l) => /\*|\brequired\b/i.test(l.textContent ?? ''))
}

/** True when the input can't be edited. */
export function isReadOnly(input: HTMLElement): boolean {
  if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) return input.disabled || input.readOnly
  return input.getAttribute('aria-disabled') === 'true' || input.getAttribute('aria-readonly') === 'true'
}

/** The preview region. */
export function findPreview(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: 'Preview' }, { timeout: 5000 })
}

export async function choosePreviewState(user: User, preview: HTMLElement, state: string): Promise<void> {
  await user.selectOptions(within(preview).getByLabelText('Preview state'), state)
}

/** The preview's sections (outermost articles), in document order. */
export function previewSections(preview: HTMLElement): HTMLElement[] {
  const all = within(preview).queryAllByRole('article')
  return all.filter((a) => !all.some((o) => o !== a && o.contains(a)))
}

export function previewKeys(preview: HTMLElement): string[] {
  return previewSections(preview).map((a) => a.getAttribute('aria-label') ?? '')
}

export function previewSection(preview: HTMLElement, key: string): HTMLElement {
  const found = previewSections(preview).filter((a) => a.getAttribute('aria-label') === key)
  expect(found, `preview section ${key}`).toHaveLength(1)
  return found[0]
}

/** Sets a dialog field, whether it is a `<select>` or a text input. */
export async function setDialogField(user: User, dialog: HTMLElement, label: string, value: string): Promise<void> {
  const el = within(dialog).getByLabelText(label, { exact: true })
  if (el instanceof HTMLSelectElement) {
    await user.selectOptions(el, value)
    return
  }
  await user.clear(el)
  el.focus()
  await user.paste(value)
  await user.tab()
}
