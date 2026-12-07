// Helpers for #2's canvas acceptance tests. The workspace is the real domain's openWorkspace over a memory store holding
// a fixture; only the StudioClient (the edge to the local API) is faked.
import { expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '@/App'
import { writeView } from '@/app/collapsedRegions'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import { createMemoryStore, type MemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace, type Workspace } from '@/domain/workspace'
import type { Artifact, WorkflowDefinition } from '@/domain/artifacts/types'
import { fixtureFiles } from './fixtureFiles'

export const ROOT = '/home/author/one-trade-artifacts'

export type User = ReturnType<typeof userEvent.setup>

/** Loads a fixture workspace from a memory store. */
export async function loadFixture(
  name: string,
  edit?: (files: Record<string, string>) => void,
): Promise<{ files: Record<string, string>; store: MemoryStore; workspace: Workspace }> {
  const files = fixtureFiles(name)
  edit?.(files)
  const store = createMemoryStore(files)
  const workspace = await openWorkspace(store)
  return { files, store, workspace }
}

/** The loaded workflow artifact with this id. */
export function workflowArtifact(workspace: Workspace, bundle: string, id: string): Artifact {
  const artifact = findArtifact(workspace, { bundle, kind: 'workflow', id })
  expect(artifact, `workflow ${id}`).toBeDefined()
  return artifact!
}

/** The definition of a loaded workflow. */
export function workflowDefinition(workspace: Workspace, bundle: string, id: string): WorkflowDefinition {
  const artifact = workflowArtifact(workspace, bundle, id)
  expect(artifact.loadError).toBeNull()
  if (artifact.model?.kind !== 'workflow') throw new Error(`${id} is not a loaded workflow`)
  return artifact.model.value
}

/**
 * Renders the app over `store`, opens the workspace through the screen and waits for the bundle list. Returns the user
 * and the client.
 */
export async function renderOpenedApp(
  store: MemoryStore,
  bundle: string,
): Promise<{ user: User; client: StudioClient }> {
  const workspace = await openWorkspace(store)
  const opened: OpenedWorkspace = { root: ROOT, selectedBundle: bundle, store, workspace }
  const client: StudioClient = {
    open: vi.fn(() => Promise.resolve(opened)),
    create: vi.fn(() => Promise.reject(new Error('create is not part of these tests'))),
  }
  const user = userEvent.setup()
  render(<App client={client} initialPath={ROOT} />)
  await user.click(screen.getByRole('button', { name: 'Open workspace' }))
  expect(await screen.findByText(bundle)).toBeInTheDocument()
  return { user, client }
}

/** The bundle list's button for a workflow, found by `data-artifact-kind`/`data-artifact-id`. Opens the collapsed "Task
 * workflows" groups only when no such button is there. */
export function workflowButton(id: string): HTMLElement {
  const matching = (): HTMLElement[] =>
    screen.queryAllByRole('button').filter((b) => b.dataset.artifactKind === 'workflow' && b.dataset.artifactId === id)
  if (matching().length === 0) {
    for (const group of document.querySelectorAll<HTMLElement>('[data-workflow-group="task"][aria-expanded="false"]'))
      fireEvent.click(group)
  }
  const found = matching()
  if (found.length !== 1) throw new Error(`expected one workflow button for ${id}, found ${found.length}`)
  return found[0]
}

/** Activates a workflow in the bundle list by clicking it, then waits for its canvas. */
export async function openWorkflow(user: User, id: string): Promise<HTMLElement> {
  await user.click(workflowButton(id))
  return findCanvas()
}

export function findCanvas(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: 'Workflow canvas' }, { timeout: 3000 })
}

export function inspector(): HTMLElement {
  return screen.getByRole('complementary', { name: 'Inspector' })
}

export function breadcrumb(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Breadcrumb' })
}

/** Drawn nodes: the canvas elements that carry a centre (`data-x`/`data-y`) and an accessible name. */
export function drawnNodes(canvas: HTMLElement): HTMLElement[] {
  return [...canvas.querySelectorAll<HTMLElement>('[data-x][aria-label]')]
}

/** Drawn edges: the canvas elements that carry their raw ends (`data-source`/`data-target`) and an accessible name. */
export function drawnEdges(canvas: HTMLElement): Element[] {
  return [...canvas.querySelectorAll('[data-source][aria-label]')]
}

/** Waits until the canvas has drawn at least one node (the layout file is read first). */
export async function waitForNodes(canvas: HTMLElement, name: string): Promise<HTMLElement> {
  return within(canvas).findByLabelText(name, { exact: true }, { timeout: 3000 })
}

/**
 * Presses "Expand all" in the canvas tools, as a viewer does to see every node of a large workflow that opened as an
 * overview, then waits for the node named `shown` to be drawn.
 */
export async function expandAll(user: User, canvas: HTMLElement, shown: string): Promise<HTMLElement> {
  const tools = within(canvas).getByRole('toolbar', { name: 'Canvas tools' })
  await user.click(
    await within(tools).findByRole('button', { name: 'Expand all collapsed regions' }, { timeout: 3000 }),
  )
  return waitForNodes(canvas, shown)
}

/**
 * Remembers that this viewer chose to see every node of the workflow at `workflowPath`, as "Expand all" does, so it opens
 * fully expanded, with the opening viewport of a workflow that isn't an overview.
 */
export function rememberExpanded(workflowPath: string): void {
  writeView(ROOT, workflowPath, new Set())
}

/** The one drawn node with this accessible name. */
export function node(canvas: HTMLElement, name: string): HTMLElement {
  const matches = drawnNodes(canvas).filter((el) => el.getAttribute('aria-label') === name)
  expect(matches, `drawn node "${name}"`).toHaveLength(1)
  return matches[0]
}

/** The one drawn edge with this accessible name. */
export function edge(canvas: HTMLElement, name: string): Element {
  const matches = drawnEdges(canvas).filter((el) => el.getAttribute('aria-label') === name)
  expect(matches, `drawn edge "${name}"`).toHaveLength(1)
  return matches[0]
}

/** The text of each `<text>` element inside an edge, trimmed. */
export function edgeTexts(el: Element): string[] {
  return [...el.querySelectorAll('text')].map((t) => (t.textContent ?? '').trim())
}

export function centreOf(el: Element): { x: number; y: number } {
  return { x: Number(el.getAttribute('data-x')), y: Number(el.getAttribute('data-y')) }
}

/**
 * The element's text nodes joined with spaces and white space collapsed, so a label and its value in separate elements
 * (`<dt>Nodes</dt><dd>3</dd>`) read as "Nodes 3". Text either side of a `<wbr>` stays one word.
 */
export function textOf(el: Element): string {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const parts: string[] = []
  for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
    // A <wbr> is a line-break opportunity inside a word, not a gap between words.
    if (n.previousSibling?.nodeName === 'WBR' && parts.length > 0) parts[parts.length - 1] += n.nodeValue ?? ''
    else parts.push(n.nodeValue ?? '')
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A label followed by its value ("Nodes 3", "mode: DIFFERENT_TEMPLATES"), or the value followed by the label ("3 nodes"). */
export function labelled(label: string, value: string | number): RegExp {
  const l = escape(label)
  const v = escape(String(value))
  return new RegExp(`(^|[^\\w])${l}[\\s:=]*${v}(?![\\w-])|(^|[^\\w-])${v}\\s+${l}(?!\\w)`, 'i')
}
