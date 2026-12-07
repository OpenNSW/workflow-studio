// Helpers for #5's workflow editing acceptance tests. They build on canvasApp.tsx: the app over a memory store holding a
// fixture, wrapped by spyStore so every applyChange is recorded; only the StudioClient is faked.
import { expect } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { Change } from '@/domain/storage'
import type { MemoryStore } from '@/domain/memoryStore'
import {
  edge,
  expandAll as expandAllOn,
  inspector,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  waitForNodes,
  type User,
} from './canvasApp'
import { spyStore } from './spyStore'
import { turnOnEdit } from './editMode'

export interface EditableApp {
  user: User
  canvas: HTMLElement
  /** The store the app writes through; every applyChange is recorded in `calls`. */
  store: MemoryStore
  calls: Change[]
  /** The fixture's files as loaded, before any edit. */
  files: Record<string, string>
}

/**
 * Loads `fixture` (optionally edited first), renders the app over a spying store, opens `bundle`, then the workflow
 * named `workflowId` in the bundle list, presses "Expand all" when `expandAll` is set (for a workflow that opens as an
 * overview), waits for `firstNode` to be drawn, and presses "Edit".
 */
export async function openEditable(
  fixture: string,
  bundle: string,
  workflowId: string,
  {
    firstNode = 'START start',
    edit,
    expandAll = false,
  }: { firstNode?: string; edit?: (files: Record<string, string>) => void; expandAll?: boolean } = {},
): Promise<EditableApp> {
  const { files, store: inner } = await loadFixture(fixture, edit)
  const { store, calls } = spyStore(inner)
  const { user } = await renderOpenedApp(store, bundle)
  const canvas = await openWorkflow(user, workflowId)
  if (expandAll) await expandAllOn(user, canvas, firstNode)
  await waitForNodes(canvas, firstNode)
  turnOnEdit()
  return { user, canvas, store, calls, files: { ...files } }
}

/** The editing toolbar, `role="toolbar"` named "Workflow editing"; presses "Edit" first when needed. */
export function toolbar(): HTMLElement {
  turnOnEdit()
  return screen.getByRole('toolbar', { name: 'Workflow editing' })
}

export function findToolbar(): Promise<HTMLElement> {
  turnOnEdit()
  return screen.findByRole('toolbar', { name: 'Workflow editing' }, { timeout: 3000 })
}

export function toolbarButton(name: 'Undo' | 'Redo' | 'Save'): HTMLElement {
  return within(toolbar()).getByRole('button', { name })
}

/** True while the toolbar shows the "Unsaved changes" status. */
export function showsDirty(): boolean {
  const status = within(toolbar()).queryByRole('status')
  return status !== null && /unsaved changes/i.test(status.textContent ?? '')
}

/**
 * Presses "Edit" when needed, then selects the side panel's tab `name` when it is there and not selected. Radix tabs
 * activate on mouse down.
 */
function showTab(name: 'Add' | 'Selection'): void {
  turnOnEdit()
  const tab = screen.queryByRole('tab', { name })
  if (tab === null || tab.getAttribute('aria-selected') === 'true') return
  fireEvent.mouseDown(tab, { button: 0 })
  fireEvent.click(tab)
}

const showAddTab = (): void => showTab('Add')

/** The palette, `<section aria-label="Palette">`, in the side panel's "Add" tab. */
export function palette(): HTMLElement {
  showAddTab()
  return screen.getByRole('region', { name: 'Palette' })
}

export function findPalette(): Promise<HTMLElement> {
  return waitFor(
    () => {
      showAddTab()
      return screen.getByRole('region', { name: 'Palette' })
    },
    { timeout: 3000 },
  )
}

/** The palette group named `title`. */
export function paletteGroup(title: string): HTMLElement {
  return within(palette()).getByRole('group', { name: title })
}

/** Names of the buttons in a container, in document order. */
export function buttonNames(container: HTMLElement): string[] {
  return within(container)
    .queryAllByRole('button')
    .map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '')
    .map((s) => s.trim())
}

/** An inspector field by its label; presses "Edit" first when needed. */
export function field(label: string): HTMLInputElement {
  turnOnEdit()
  return within(inspector()).getByLabelText<HTMLInputElement>(label, { exact: true })
}

/** An inspector field by its label, once it shows; presses "Edit" and selects the "Selection" tab first when needed. */
export async function findField(label: string): Promise<HTMLInputElement> {
  return waitFor(
    () => {
      showTab('Selection')
      return within(inspector()).getByLabelText<HTMLInputElement>(label, { exact: true })
    },
    { timeout: 3000 },
  )
}

/** Replaces an inspector field's text and commits it with Enter. Returns the field. */
export async function commitField(user: User, label: string, text: string): Promise<HTMLInputElement> {
  const f = await findField(label)
  await user.clear(f)
  if (text !== '') await user.type(f, text)
  await user.type(f, '{Enter}')
  return f
}

/** Selects a drawn node by clicking it. */
export async function selectNode(user: User, canvas: HTMLElement, name: string): Promise<void> {
  await user.click(node(canvas, name))
}

/** Selects a drawn edge from the keyboard: focus it (the roving focus), then Space. */
export async function selectEdge(user: User, canvas: HTMLElement, id: string): Promise<void> {
  ;(edge(canvas, `edge ${id}`) as HTMLElement).focus()
  await user.keyboard(' ')
}

/** Clears the selection from the keyboard: focus a drawn node, then Escape. */
export async function clearSelection(user: User, canvas: HTMLElement, anyNode: string): Promise<void> {
  node(canvas, anyNode).focus()
  await user.keyboard('{Escape}')
}

export async function pressSave(user: User): Promise<void> {
  await user.keyboard('{Control>}s{/Control}')
}

export async function pressUndo(user: User): Promise<void> {
  await user.keyboard('{Control>}z{/Control}')
}

/** The paths one recorded change writes, sorted. */
export function writtenPaths(change: Change): string[] {
  return change.writes.map((w) => w.path).sort()
}

/** The text a recorded change writes to `path`. */
export function writtenText(change: Change, path: string): string {
  const w = change.writes.find((x) => x.path === path)
  expect(w, `a write to ${path}`).toBeDefined()
  return w!.text
}
