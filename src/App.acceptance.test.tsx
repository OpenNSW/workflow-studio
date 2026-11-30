// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), opened through the app over a memory store
// that records every change. Nodes and edges are found by their accessible names.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import {
  breadcrumb,
  drawnEdges,
  drawnNodes,
  loadFixture,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
  workflowArtifact,
  workflowButton,
  type User,
} from '@/test/acceptance/canvasApp'

const REVIEW_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'

/** Clicks every drawn node and edge in turn, then pans, zooms and fits the view by pointer, keys and buttons. */
async function exercise(user: User, canvas: HTMLElement): Promise<void> {
  const nodes = drawnNodes(canvas)
  const edges = drawnEdges(canvas)
  expect(nodes.length).toBeGreaterThan(0)
  expect(edges.length).toBeGreaterThan(0)
  for (const el of [...nodes, ...edges]) await user.click(el)
  await user.keyboard('{Escape}')

  const pane = canvas.querySelector('.react-flow__pane') ?? canvas
  fireEvent.mouseDown(pane, { button: 0, clientX: 100, clientY: 100, view: window })
  fireEvent.mouseMove(window, { button: 0, clientX: 180, clientY: 140, view: window })
  fireEvent.mouseUp(window, { button: 0, clientX: 180, clientY: 140, view: window })
  fireEvent.wheel(pane, { deltaY: -100, clientX: 150, clientY: 150 })

  nodes[0].focus()
  await user.keyboard('+')
  await user.keyboard('-')
  await user.keyboard('0')
  await user.click(within(canvas).getByRole('button', { name: /zoom in/i }))
  await user.click(within(canvas).getByRole('button', { name: /zoom out/i }))
  await user.click(within(canvas).getByRole('button', { name: /fit/i }))
}

describe('AT-N1: the canvas writes nothing', () => {
  it('AT-N1: opening both workflows, selecting every element, panning, zooming and fitting never calls applyChange', async () => {
    const { store, files } = await loadFixture('workspace-npqs')
    const applyChange = vi.spyOn(store, 'applyChange')
    const { user } = await renderOpenedApp(store, 'npqs')

    for (const [id, first] of [
      ['npqs_visual_sample_draw', 'START start'],
      ['npqs-visual-sample-draw--review-workflow', 'START start'],
    ] as const) {
      const canvas = await openWorkflow(user, id)
      await waitForNodes(canvas, first)
      await exercise(user, canvas)
      await user.click(within(breadcrumb()).getByRole('button', { name: 'npqs' }))
      await waitFor(() => expect(workflowButton(id)).toBeInTheDocument())
    }

    expect(applyChange).not.toHaveBeenCalled()
    expect(store.changes()).toEqual([])
    expect(store.files()).toEqual(files)
  }, 30_000)
})

describe('AT-N4: a workflow that didn’t load shows its error', () => {
  it('AT-N4: truncated review_workflow.json shows the load error with path and line, no canvas, and a way back', async () => {
    const { store, workspace } = await loadFixture('workspace-npqs', (files) => {
      files[REVIEW_WF] = files[REVIEW_WF].split('\n').slice(0, 10).join('\n')
    })
    const broken = workflowArtifact(workspace, 'npqs', 'npqs-visual-sample-draw--review-workflow')
    expect(broken.loadError).not.toBeNull()
    const { line, message } = broken.loadError!
    expect(line).toBeDefined()

    const { user } = await renderOpenedApp(store, 'npqs')
    workflowButton('npqs-visual-sample-draw--review-workflow').focus()
    await user.keyboard('{Enter}')

    const nav = await screen.findByRole('navigation', { name: 'Breadcrumb' })
    expect(textOf(nav)).toMatch(/^npqs\s*›\s*npqs-visual-sample-draw--review-workflow$/)
    const main = textOf(document.body)
    expect(main).toContain(REVIEW_WF)
    expect(main).toContain(message)
    expect(main).toMatch(new RegExp(`\\bline\\W*${line}\\b`, 'i'))
    expect(screen.queryByRole('region', { name: 'Workflow canvas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Inspector' })).not.toBeInTheDocument()

    await user.click(within(nav).getByRole('button', { name: 'npqs' }))
    await waitFor(() => expect(workflowButton('npqs_visual_sample_draw')).toBeInTheDocument())
    expect(screen.queryByRole('region', { name: 'Workflow canvas' })).not.toBeInTheDocument()
  })
})
