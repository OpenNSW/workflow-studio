// Acceptance tests for #20: macro and task workflows listed apart under each bundle's `workflow` heading.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), edited in memory per case. The listing is the
// real domain's openWorkspace over a memory store; only the StudioClient (the edge to the local API) is faked.
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryStore, type MemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { buildReferenceIndex } from '@/domain/references'
import type { OpenedWorkspace, StudioClient } from '@/client/studioClient'
import { layoutPathFor } from '@/shared/paths'
import { WorkspaceScreen } from '@/workspace/WorkspaceScreen'
import { fixtureFiles, MANIFEST, WF } from '@/test/acceptance/fixtureFiles'
import {
  breadcrumb,
  findCanvas,
  loadFixture,
  renderOpenedApp,
  ROOT,
  textOf,
  waitForNodes,
} from '@/test/acceptance/canvasApp'
import { before } from '@/test/acceptance/drilldownApp'

const MACRO = 'npqs_visual_sample_draw'
const TASK_WF = 'npqs-visual-sample-draw--review-workflow'
const TASK_WF_PATH = 'npqs/npqs_visual_sample_draw/review_workflow.json'
const TEMPLATE = 'npqs-visual-sample-draw--review'
const TEMPLATE_PATH = 'npqs/npqs_visual_sample_draw/task_template.json'

type SubGroup = 'Macro workflows' | 'Task workflows' | 'Other workflows'

function editManifest(
  files: Record<string, string>,
  change: (rows: Record<string, string>[]) => Record<string, string>[],
) {
  const manifest = JSON.parse(files[MANIFEST]) as { artifacts: Record<string, string>[] }
  manifest.artifacts = change(manifest.artifacts)
  files[MANIFEST] = `${JSON.stringify(manifest, null, 2)}\n`
}

async function listing(
  edit?: (files: Record<string, string>) => void,
): Promise<{ opened: OpenedWorkspace; store: MemoryStore }> {
  const files = fixtureFiles()
  edit?.(files)
  const store = createMemoryStore(files)
  const workspace = await openWorkspace(store)
  return { opened: { root: ROOT, selectedBundle: 'npqs', store, workspace }, store }
}

/** Renders the workspace screen, opens the workspace through it and waits for the bundle list. */
async function showScreen(opened: OpenedWorkspace): Promise<void> {
  const client: StudioClient = {
    open: vi.fn(() => Promise.resolve(opened)),
    create: vi.fn(() => Promise.reject(new Error('create is not part of these tests'))),
  }
  const user = userEvent.setup()
  render(<WorkspaceScreen client={client} initialPath={`${ROOT}/npqs`} />)
  await user.click(screen.getByRole('button', { name: /^open\b/i }))
  await waitFor(() => expect(client.open).toHaveBeenCalledWith(`${ROOT}/npqs`))
  expect(await screen.findByText('npqs')).toBeInTheDocument()
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function kindHeading(kind: string): HTMLElement {
  return screen.getByRole('heading', { level: 3, name: new RegExp(`^${escape(kind)}(\\s|\\(|$)`) })
}

function subGroupHeading(title: SubGroup): HTMLElement | null {
  return screen.queryByRole('heading', { level: 4, name: new RegExp(`^${title}\\s*\\(?\\d+\\)?$`) })
}

/** A sub-group's heading, its count, and the list items between it and the next heading. */
function subGroup(title: SubGroup): { heading: HTMLElement; count: number; items: HTMLElement[] } {
  const heading = subGroupHeading(title)
  expect(heading, `"${title}" heading`).not.toBeNull()
  const count = Number(/(\d+)\)?$/.exec(textOf(heading!))![1])
  const headings = [...document.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6, [role="heading"]')]
  const next = headings.find((h) => before(heading!, h))
  const items = [...document.querySelectorAll<HTMLElement>('li')].filter(
    (li) => before(heading!, li) && (next === undefined || before(li, next)),
  )
  const innermost = items.filter((li) => !items.some((other) => other !== li && li.contains(other)))
  return { heading: heading!, count, items: innermost }
}

function itemOf(el: HTMLElement): HTMLElement {
  const item = el.closest<HTMLElement>('li, tr, [role="listitem"], [role="row"]')
  expect(item, `list item around ${el.textContent ?? ''}`).not.toBeNull()
  return item!
}

/** The one list item that shows this artifact id. */
function itemFor(id: string): HTMLElement {
  return itemOf(screen.getByText(id))
}

/** The ids shown by a sub-group's items, in order. */
function idsIn(items: HTMLElement[], candidates: string[]): string[] {
  return items.map((li) => {
    const found = candidates.filter((id) => within(li).queryByText(id) !== null)
    expect(found, `one workflow id in item "${textOf(li)}"`).toHaveLength(1)
    return found[0]
  })
}

const pinned = (level: 'macro' | 'task'): string =>
  `${JSON.stringify({ schema: 'workflow-studio/layout@1', level, nodes: [] }, null, 2)}\n`

describe('AT-1: two sub-groups under workflow', () => {
  it('AT-1: "Macro workflows" lists npqs_visual_sample_draw, then "Task workflows" lists the task workflow, each with its count', async () => {
    const { opened } = await listing()
    await showScreen(opened)

    const macro = subGroup('Macro workflows')
    const task = subGroup('Task workflows')
    expect(subGroupHeading('Other workflows')).toBeNull()

    expect(macro.count).toBe(1)
    expect(idsIn(macro.items, [MACRO, TASK_WF])).toEqual([MACRO])
    expect(task.count).toBe(1)
    expect(idsIn(task.items, [MACRO, TASK_WF])).toEqual([TASK_WF])

    // Both sit under the workflow heading, macro first, before the next kind's heading.
    const workflowHeading = kindHeading('workflow')
    expect(before(workflowHeading, macro.heading)).toBe(true)
    expect(before(macro.heading, task.heading)).toBe(true)
    expect(before(task.heading, kindHeading('task_template'))).toBe(true)
    // The kind heading still counts every workflow.
    expect(textOf(workflowHeading)).toMatch(/^workflow\s*\(?2\)?$/)
  })
})

describe('AT-2: a task workflow names the task template that runs it', () => {
  it('AT-2: the task workflow item shows the id of the task template whose workflow_id names it', async () => {
    const { opened } = await listing()
    await showScreen(opened)

    // The template id never stands alone: its own task_template item is the only element showing exactly it.
    expect(screen.getAllByText(TEMPLATE)).toHaveLength(1)
    const [taskItem] = subGroup('Task workflows').items
    expect(within(taskItem).getByText(`Run by task template ${TEMPLATE}`)).toBeInTheDocument()
    expect(within(itemFor(MACRO)).queryByText(/Run by/)).toBeNull()
  })

  it('AT-2: a task workflow run by two task templates names both in one line', async () => {
    const SECOND = 'npqs-visual-sample-draw--review-again'
    const SECOND_PATH = 'npqs_visual_sample_draw/task_template_again.json'
    const { opened } = await listing((files) => {
      files[`npqs/${SECOND_PATH}`] = files[TEMPLATE_PATH].replace(`"id": "${TEMPLATE}"`, `"id": "${SECOND}"`)
      editManifest(files, (rows) => [...rows, { id: SECOND, kind: 'task_template', version: '', path: SECOND_PATH }])
    })
    const index = buildReferenceIndex(opened.workspace)
    const taskWf = opened.workspace.bundles[0].artifacts.find((a) => a.ref.id === TASK_WF)!
    const runBy = [
      ...new Set(
        index
          .incoming(taskWf.ref)
          .filter((r) => r.pointer === '/workflow_id')
          .map((r) => r.from.id),
      ),
    ]
    expect([...runBy].sort()).toEqual([TEMPLATE, SECOND].sort())
    await showScreen(opened)

    const [taskItem] = subGroup('Task workflows').items
    expect(within(taskItem).getByText(`Run by task templates ${runBy.join(', ')}`)).toBeInTheDocument()
  })
})

describe('AT-3: pins win', () => {
  it('AT-3: a workflow no task template names, pinned task in its .layout file, is listed under "Task workflows" with no template named', async () => {
    const layout = layoutPathFor(WF)!
    const { opened } = await listing((files) => {
      files[layout] = pinned('task')
    })
    // Without the pin, the studio infers macro, and no task template names it.
    const macroArtifact = opened.workspace.bundles[0].artifacts.find((a) => a.ref.id === MACRO)!
    const inferred = buildReferenceIndex(opened.workspace)
    expect(inferred.levelOf(macroArtifact.ref).level).toBe('macro')
    expect(inferred.incoming(macroArtifact.ref).filter((r) => r.pointer === '/workflow_id')).toEqual([])

    await showScreen(opened)

    await waitFor(
      () => {
        expect(subGroupHeading('Macro workflows')).toBeNull()
        expect(subGroup('Task workflows').count).toBe(2)
      },
      { timeout: 3000 },
    )
    const task = subGroup('Task workflows')
    expect(idsIn(task.items, [MACRO, TASK_WF])).toEqual([MACRO, TASK_WF])
    expect(task.items[0]).not.toHaveTextContent(/Run by/)
    expect(within(task.items[1]).getByText(`Run by task template ${TEMPLATE}`)).toBeInTheDocument()
    expect(subGroupHeading('Other workflows')).toBeNull()
  })
})

describe('AT-4: opening still works from both sub-groups', () => {
  it('AT-4: a workflow opens on the canvas from "Macro workflows" and from "Task workflows"', async () => {
    const { store } = await loadFixture('workspace-npqs')
    const { user } = await renderOpenedApp(store, 'npqs')

    const [macroItem] = subGroup('Macro workflows').items
    await user.click(within(macroItem).getByRole('button', { name: MACRO }))
    let canvas = await findCanvas()
    await waitForNodes(canvas, 'TASK review_application')
    expect(textOf(breadcrumb())).toMatch(new RegExp(`${escape(MACRO)}$`))

    await user.click(within(breadcrumb()).getByRole('button', { name: 'npqs' }))
    const [taskItem] = (await waitFor(() => subGroup('Task workflows'))).items
    await user.click(screen.getByRole('button', { name: 'Show task workflows' }))
    await user.click(within(taskItem).getByRole('button', { name: TASK_WF }))
    canvas = await findCanvas()
    await waitForNodes(canvas, 'TASK userform')
    expect(textOf(breadcrumb())).toMatch(new RegExp(`${escape(TASK_WF)}$`))
  })
})

describe('AT-N1: a workflow that fails to load', () => {
  // #11's AT-10 (WorkspaceScreen.acceptance.test.tsx) is unchanged and covers the render.json variant; this case breaks
  // a workflow file instead.
  it('AT-N1: the broken workflow appears once, in "Other workflows" with its error, and nowhere else', async () => {
    const { opened } = await listing((files) => {
      files[TASK_WF_PATH] = files[TASK_WF_PATH].split('\n').slice(0, 6).join('\n')
    })
    const artifacts = opened.workspace.bundles[0].artifacts
    const broken = artifacts.filter((a) => a.loadError)
    expect(broken.map((a) => a.ref.id)).toEqual([TASK_WF])
    const errorMessage = broken[0].loadError!.message
    await showScreen(opened)

    // AT-10's protected shape: the kind heading starts with the kind and each artifact sits in its own item.
    expect(kindHeading('workflow')).toBeInTheDocument()
    for (const a of artifacts) {
      const item = itemOf(screen.getByText(a.ref.id))
      if (a.loadError) expect(item).toHaveTextContent(errorMessage)
      else expect(item).not.toHaveTextContent(errorMessage)
    }

    expect(screen.getAllByText(TASK_WF)).toHaveLength(1)
    expect(screen.getAllByText(errorMessage)).toHaveLength(1)

    const other = subGroup('Other workflows')
    expect(other.count).toBe(1)
    expect(idsIn(other.items, [MACRO, TASK_WF])).toEqual([TASK_WF])
    expect(other.items[0]).toHaveTextContent(errorMessage)

    expect(idsIn(subGroup('Macro workflows').items, [MACRO, TASK_WF])).toEqual([MACRO])
    expect(subGroupHeading('Task workflows')).toBeNull()
    expect(before(subGroup('Macro workflows').heading, other.heading)).toBe(true)
  })
})

describe('AT-N2: no empty sub-groups', () => {
  it('AT-N2: a bundle with only macro workflows shows no "Task workflows" or "Other workflows" heading', async () => {
    const { opened, store } = await listing((files) =>
      editManifest(files, (rows) => rows.filter((r) => r.id !== TASK_WF)),
    )
    const workflows = opened.workspace.bundles[0].artifacts.filter((a) => a.ref.kind === 'workflow')
    expect(workflows.map((w) => w.ref.id)).toEqual([MACRO])
    const read = vi.spyOn(store, 'read')
    await showScreen(opened)

    const macro = subGroup('Macro workflows')
    expect(macro.count).toBe(1)
    expect(idsIn(macro.items, [MACRO])).toEqual([MACRO])
    // Wait for the level pins to be read, so the check holds after the list settles.
    const layout = layoutPathFor(WF)!
    await waitFor(() => expect(read.mock.calls.some(([paths]) => paths.includes(layout))).toBe(true), { timeout: 3000 })
    await read.mock.results.at(-1)?.value
    await waitFor(() => expect(subGroupHeading('Macro workflows')).not.toBeNull())
    expect(subGroupHeading('Task workflows')).toBeNull()
    expect(subGroupHeading('Other workflows')).toBeNull()
    expect(screen.queryByRole('heading', { name: /^(Task|Other) workflows/ })).toBeNull()
  })
})
