// Acceptance tests for #21b: crumbs show names (F8), one-line crumbs that shrink (F9b) and the agency-side note (F10).
// Unit cases build stacks by hand (the ones #3's AT-1 and AT-7 build). Ui cases use test/fixtures/acceptance/workspace-npqs
// and workspace-tnsw-npqs (see SOURCES.md in each), opened through the app over a memory store; only the StudioClient is
// faked.
import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { nodeTitle } from '@/domain/displayNames'
import { buildReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'
import { Breadcrumbs, type Crumb } from '@/workspace/Breadcrumbs'
import { breadcrumbTrail, crossingOf, type CrumbTitles, type StudioView, type ViewOrigin } from '@/workspace/viewStack'
import type { ArtifactRef } from '@/domain/artifacts/types'
import {
  breadcrumb,
  findCanvas,
  inspector,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
  workflowArtifact,
} from '@/test/acceptance/canvasApp'
import { findStepSection, openReviewTask, rowFor, trail, trailPattern } from '@/test/acceptance/drilldownApp'

const UI = 30_000
const ref = (bundle: string, id: string): ArtifactRef => ({ bundle, kind: 'workflow', id, version: '' })
const WORKSPACE: StudioView = { screen: 'workspace' }
const MACRO = ref('npqs', 'npqs_visual_sample_draw')
const AT_SITE = ref('tnsw', 'npqs-visual-sample-draw-at-site')
const MACRO_NAME = 'NPQS Draw Sample (Visual Inspection)'
const AT_SITE_NAME = 'Draw Visual Inspection Sample at Site'

const AT7_STACK: StudioView[] = [
  WORKSPACE,
  { screen: 'workflow', ref: AT_SITE, selection: { element: 'node', index: 1, id: 'officer_draw' } },
  { screen: 'workflow', ref: MACRO, from: { workflow: AT_SITE, nodeId: 'officer_draw' } },
]

const TITLES: CrumbTitles = {
  workflow: (r) => (r.id === MACRO.id ? MACRO_NAME : r.id === AT_SITE.id ? AT_SITE_NAME : null),
  node: (o: ViewOrigin) =>
    o.nodeId === 'officer_draw' ? 'Officer draw' : o.nodeId === 'review_application' ? 'Review' : null,
}

/** The title a node has on the canvas. */
function titleOf(ws: Workspace, bundle: string, workflowId: string, nodeId: string): string {
  const artifact = workflowArtifact(ws, bundle, workflowId)
  if (artifact.model?.kind !== 'workflow') throw new Error(`${workflowId} is not a loaded workflow`)
  const at = artifact.model.value.nodes.findIndex((n) => n.id === nodeId)
  return nodeTitle(ws, buildReferenceIndex(ws), artifact, at)
}

/** The crumb `<li>` whose data-crumb is `label`. */
function crumb(label: string): HTMLElement {
  const found = [...breadcrumb().querySelectorAll<HTMLElement>('[data-crumb]')].filter(
    (e) => e.getAttribute('data-crumb') === label,
  )
  expect(found, `one crumb ${label}`).toHaveLength(1)
  return found[0]
}

/** True when the element or one inside it has a `title` attribute that holds `value`. */
const titleHolds = (el: HTMLElement, value: string): boolean =>
  [el, ...el.querySelectorAll('[title]')].some((t) => (t.getAttribute('title') ?? '').includes(value))

describe('F8 (unit): breadcrumbTrail with and without titles', () => {
  it('F8: without titles each crumb is exactly { label, depth }', () => {
    for (const c of breadcrumbTrail(AT7_STACK)) expect(Object.keys(c).sort()).toEqual(['depth', 'label'])
  })

  it('F8: with titles, #3 AT-7’s trail keeps its labels and gains kinds and names', () => {
    expect(breadcrumbTrail(AT7_STACK, TITLES)).toEqual([
      { label: 'tnsw', depth: 0, kind: 'bundle', title: 'tnsw' },
      { label: 'npqs-visual-sample-draw-at-site', depth: 1, kind: 'view', title: AT_SITE_NAME },
      { label: 'officer_draw', depth: 1, kind: 'node', title: 'Officer draw' },
      { label: 'npqs', depth: null, kind: 'bundle', title: 'npqs' },
      { label: 'npqs_visual_sample_draw', depth: 2, kind: 'view', title: MACRO_NAME },
    ])
  })

  it('F8: a task view opened from a node is titled by that node; without an origin, by its template id; a workflow without a name by its id', () => {
    const task: StudioView[] = [
      WORKSPACE,
      { screen: 'workflow', ref: MACRO },
      {
        screen: 'task',
        bundle: 'npqs',
        templateId: 'npqs-visual-sample-draw--review',
        kinds: ['task_template'],
        from: { workflow: MACRO, nodeId: 'review_application' },
      },
    ]
    expect(breadcrumbTrail(task, TITLES)[2]).toEqual({
      label: 'review_application (npqs-visual-sample-draw--review)',
      depth: 2,
      kind: 'view',
      title: 'Review',
    })
    const bare: StudioView[] = [
      WORKSPACE,
      { screen: 'workflow', ref: ref('npqs', 'nameless') },
      { screen: 'task', bundle: 'npqs', templateId: 'some-template', kinds: ['task_template'] },
    ]
    const trailOf = breadcrumbTrail(bare, TITLES)
    expect(trailOf[1]).toMatchObject({ label: 'nameless', title: 'nameless' })
    expect(trailOf[2]).toMatchObject({ label: 'some-template', title: 'some-template' })
  })
})

describe('F8 / F9b (unit): Breadcrumbs', () => {
  const crumbs: Crumb[] = [
    { label: 'tnsw', title: 'tnsw', kind: 'bundle', onActivate: () => {} },
    { label: 'npqs-visual-sample-draw-at-site', title: AT_SITE_NAME, kind: 'view', onActivate: () => {} },
    { label: 'officer_draw', title: 'Officer draw', kind: 'node', onActivate: () => {} },
    { label: 'npqs', title: 'npqs', kind: 'bundle' },
    { label: 'npqs_visual_sample_draw', title: MACRO_NAME, kind: 'view' },
  ]

  it('F8: each crumb carries data-crumb, shows its title, and has its id label in a title attribute when they differ', () => {
    render(<Breadcrumbs crumbs={crumbs} />)
    const items = [...breadcrumb().querySelectorAll<HTMLElement>('li[data-crumb]')]
    expect(items.map((li) => li.getAttribute('data-crumb'))).toEqual(crumbs.map((c) => c.label))
    expect(textOf(crumb('npqs-visual-sample-draw-at-site'))).toBe(AT_SITE_NAME)
    expect(titleHolds(crumb('npqs-visual-sample-draw-at-site'), 'npqs-visual-sample-draw-at-site')).toBe(true)
    expect(textOf(crumb('npqs_visual_sample_draw'))).toBe(MACRO_NAME)
    expect(crumb('npqs_visual_sample_draw').querySelector('[aria-current="page"]')).not.toBeNull()
    // A bundle crumb that goes nowhere is a badge, not a button.
    expect(within(crumb('npqs')).queryByRole('button')).toBeNull()
    expect(crumb('npqs').querySelector('.rt-Badge')).not.toBeNull()
    expect(within(crumb('tnsw')).getByRole('button', { name: 'tnsw' })).toBeInTheDocument()
  })

  it('F9b: the list stays on one line; every crumb can shrink, middle crumbs before the current one', () => {
    render(<Breadcrumbs crumbs={crumbs} />)
    const list = breadcrumb().querySelector('ol')!
    expect(list).toHaveClass('flex-nowrap')
    expect(list).toHaveClass('overflow-hidden')
    const items = [...breadcrumb().querySelectorAll<HTMLElement>('li[data-crumb]')]
    for (const li of items) expect(li, li.getAttribute('data-crumb')!).toHaveClass('min-w-0')
    const [first, ...rest] = items
    const current = rest.pop()!
    for (const middle of rest) expect(middle, middle.getAttribute('data-crumb')!).toHaveClass('shrink')
    expect(current).toHaveClass('shrink-[0.2]')
    expect(current).not.toHaveClass('shrink')
    expect(first).toHaveClass('min-w-[8ch]')
    expect(current).toHaveClass('min-w-[8ch]')
    // Every crumb stays in the DOM, with its full name and id in a title.
    for (const li of items) {
      const label = li.getAttribute('data-crumb')!
      const titled = [li, ...li.querySelectorAll('[title]')].map((el) => el.getAttribute('title') ?? '')
      const name = crumbs.find((c) => c.label === label)!.title!
      if (name !== label)
        expect(
          titled.some((t) => t.includes(name) && t.includes(label)),
          label,
        ).toBe(true)
    }
  })
})

describe('F10 (unit): crossingOf', () => {
  it('F10: #3 AT-7’s stack crosses from tnsw at officer_draw into npqs', () => {
    expect(crossingOf(AT7_STACK)).toEqual({
      bundle: 'npqs',
      fromBundle: 'tnsw',
      origin: { workflow: AT_SITE, nodeId: 'officer_draw' },
      originDepth: 1,
    })
  })

  it('F10: a stack that stays in one bundle, or holds only the workspace, has no crossing', () => {
    expect(crossingOf([WORKSPACE])).toBeNull()
    expect(
      crossingOf([
        WORKSPACE,
        { screen: 'workflow', ref: MACRO },
        { screen: 'workflow', ref: ref('npqs', 'npqs-visual-sample-draw--review-workflow') },
      ]),
    ).toBeNull()
  })
})

describe('F8: crumbs show names', () => {
  it(
    'F8: the macro crumb reads its name with data-crumb set to its id; the task crumb reads the node’s title, with the id label in title',
    async () => {
      const { store, workspace } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const macro = await openWorkflow(user, 'npqs_visual_sample_draw')
      await waitForNodes(macro, 'TASK review_application')
      expect(textOf(crumb('npqs_visual_sample_draw'))).toBe(MACRO_NAME)
      expect(trail()).toBe('npqs › npqs_visual_sample_draw')
      await user.click(within(breadcrumb()).getByRole('button', { name: 'npqs' }))

      await openReviewTask(user)
      const label = 'review_application (npqs-visual-sample-draw--review)'
      const task = crumb(label)
      expect(textOf(task)).toBe(titleOf(workspace, 'npqs', 'npqs_visual_sample_draw', 'review_application'))
      expect(titleHolds(task, label)).toBe(true)
      expect(textOf(crumb('npqs_visual_sample_draw'))).toBe(MACRO_NAME)
    },
    UI,
  )
})

describe('F10: the agency side is called out', () => {
  it(
    'F10: after "Open the agency side", a note names npqs and the origin’s title; "Back to tnsw" shows the at-site view with officer_draw selected',
    async () => {
      const { store, workspace } = await loadFixture('workspace-tnsw-npqs')
      const { user } = await renderOpenedApp(store, 'tnsw')
      const canvas = await openWorkflow(user, 'npqs-visual-sample-draw-at-site')
      await waitForNodes(canvas, 'TASK officer_draw')
      expect(screen.queryByRole('note', { name: 'Agency side' })).toBeNull()

      await user.click(node(canvas, 'TASK officer_draw'))
      const link = rowFor(await findStepSection(), 'service_workflow_id')
      await user.click(within(link).getByRole('button', { name: /^Open the agency side/ }))
      await waitForNodes(await findCanvas(), 'TASK review_application')

      const note = await screen.findByRole('note', { name: 'Agency side' })
      const text = textOf(note)
      expect(text).toContain('npqs')
      expect(text).toContain('tnsw')
      expect(text).toContain(titleOf(workspace, 'tnsw', 'npqs-visual-sample-draw-at-site', 'officer_draw'))

      await user.click(within(note).getByRole('button', { name: 'Back to tnsw' }))
      const back = await findCanvas()
      await waitForNodes(back, 'TASK officer_draw')
      expect(trail()).toMatch(trailPattern(['tnsw', 'npqs-visual-sample-draw-at-site']))
      await waitFor(() => expect(node(back, 'TASK officer_draw')).toHaveClass('selected'))
      expect(textOf(await findStepSection())).toContain('npqs-visual-sample-draw--officer-draw')
      expect(textOf(inspector())).toContain('officer_draw')
      expect(screen.queryByRole('note', { name: 'Agency side' })).toBeNull()
    },
    UI,
  )
})
