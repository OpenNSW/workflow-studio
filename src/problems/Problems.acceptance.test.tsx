// Acceptance tests for #7 (validate workflows against TNSW's load-time rules), ui layer: the app over a memory store
// wrapped by spyStore, which records every applyChange; only the StudioClient is faked. Expected messages come from the
// exported validator over the same variant, so the UI is held to show what the domain reports.
// The problems panel is the side panel's "Problems" tab in #21a's shell. jsdom lays nothing out, so sizeLayout gives
// the page's containers a 1024×768 size (as #21a's Find node tests do), for the centring case.
// Fixtures: test/fixtures/acceptance/workspace-npqs, workspace-npqs-apply and workspace-tnsw-macros (see SOURCES.md in
// each); broken variants are made in memory per case (noted per case).
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { validateArtifacts } from '@/domain/validation/validate'
import type { Problem } from '@/domain/validation/problem'
import {
  centreOf,
  drawnEdges,
  drawnNodes,
  inspector,
  loadFixture,
  node,
  textOf,
  waitForNodes,
} from '@/test/acceptance/canvasApp'
import { SCREEN_CRASH, openReviewTask } from '@/test/acceptance/drilldownApp'
import {
  clearSelection,
  commitField,
  findField,
  openEditable,
  pressSave,
  pressUndo,
  selectNode,
  showsDirty,
  toolbarButton,
  writtenPaths,
  writtenText,
} from '@/test/acceptance/editorApp'
import { openSpied, resetApp } from '@/test/acceptance/templateApp'
import {
  alertText,
  openProblems,
  problemButtons,
  problemNames,
  problemsCount,
  problemsTabSelected,
} from '@/test/acceptance/problemsApp'
import { choosePanelTab, sizeLayout, viewportOf } from '@/test/acceptance/panelApp'
import {
  APPLY_WF,
  NPQS_NOTIFY,
  NPQS_RENDER,
  NPQS_REVIEW_WF,
  NPQS_TASK_TEMPLATE,
  NPQS_WF,
  checkedRefs,
  errorsOf,
  refOf,
  rewrite,
  rewriteWorkflow,
  type Files,
  type Obj,
} from '@/test/acceptance/validationFixtures'

const UI = 30_000
const MACRO = 'npqs_visual_sample_draw'
const REVIEW = 'npqs-visual-sample-draw--review-workflow'
const LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/workflow.layout'
const REVIEW_LAYOUT = 'npqs/npqs_visual_sample_draw/.layout/review_workflow.layout'

const altArrow = (key: 'ArrowRight' | 'ArrowDown') => `{Alt>}{${key}}{/Alt}`
const WIDTH = 1024
const HEIGHT = 768

let restoreLayout: () => void = () => {}
beforeEach(() => {
  restoreLayout = sizeLayout(WIDTH, HEIGHT)
})
afterEach(() => {
  restoreLayout()
})

/** AT-3's variant: the macro's edge e2 targets a missing node `finish`. */
const danglingE2 = (f: Files) => rewriteWorkflow(f, NPQS_WF, (w) => (w.edges[1].target_id = 'finish'))
/** AT-10 (b): the task template's render config doesn't exist. */
const missingRender = (f: Files) => rewrite(f, NPQS_TASK_TEMPLATE, (v) => (v.render_config_id = 'missing:render'))
/** AT-10 (c): the notify step lacks its required service_id. */
const noServiceId = (f: Files) => rewrite(f, NPQS_NOTIFY, (v) => delete (v.plugin_properties as Obj).service_id)

/** The problems the validator reports for one workflow of workspace-npqs with `edit` applied. */
async function domainProblems(edit: (f: Files) => void, kind: string, id: string): Promise<Problem[]> {
  const { workspace } = await loadFixture('workspace-npqs', edit)
  return validateArtifacts(workspace, [refOf(workspace, 'npqs', kind, id)])
}

/** The dangling edge as the design's DOM contract draws it. */
function danglingEdge(canvas: HTMLElement, id: string): Element {
  const found = canvas.querySelectorAll(`[data-dangling-end][aria-label="edge ${id}"]`)
  expect(found, `dangling edge ${id}`).toHaveLength(1)
  return found[0]
}

/** True when the inspector shows edge `id` (as text or a field's value). */
function inspectorShowsEdge(id: string): boolean {
  const panel = inspector()
  const values = [...panel.querySelectorAll('input')].map((i) => i.value)
  return values.includes(id) || new RegExp(`(^|[^\\w-])${id}([^\\w-]|$)`).test(textOf(panel))
}

describe('AT-12: problems panel and canvas markers', () => {
  it(
    'AT-12: e2 → finish: the panel lists 1 error; activating it selects e2; e2’s marker describes it; the toolbar reads 1 error',
    async () => {
      const errors = errorsOf(await domainProblems(danglingE2, 'workflow', MACRO))
      expect(errors.map((p) => p.code)).toEqual(['edge_missing_node'])
      const expected = errors[0]
      const { user, canvas, calls } = await openEditable('workspace-npqs', 'npqs', MACRO, { edit: danglingE2 })

      // #2's AT-N2 still holds: the dangling edge and its placeholder are not drawn nodes or edges.
      expect(drawnNodes(canvas).map((n) => n.getAttribute('aria-label'))).toEqual([
        'START start',
        'TASK review_application',
        'END end',
      ])
      expect(drawnEdges(canvas).map((e) => e.getAttribute('aria-label'))).toEqual(['edge e1'])

      await waitFor(() => expect(problemsCount()).toMatch(/^1 error$/))
      const panel = await openProblems(user)
      const buttons = problemButtons(panel)
      expect(buttons).toHaveLength(1)
      expect(problemNames(panel)[0]).toMatch(/^Error:/)
      expect(problemNames(panel)[0]).toContain(expected.message)

      await user.click(buttons[0])
      // Activating a problem keeps the Problems tab; the selection shows in the Selection tab.
      expect(problemsTabSelected()).toBe(true)
      choosePanelTab('Selection')
      await waitFor(() => expect(inspectorShowsEdge('e2')).toBe(true))
      expect(textOf(inspector())).toMatch(/not found\W+node\W+finish/i)

      const e2 = danglingEdge(canvas, 'e2')
      expect(e2).toHaveAccessibleDescription(expect.stringContaining(expected.message))
      expect(calls).toHaveLength(0)
    },
    UI,
  )
})

describe('AT-13: a TASK node shows the errors behind it', () => {
  it(
    'AT-13: a missing render config: TASK review_application’s marker says its task template has 1 error; the workflow has none',
    async () => {
      expect(errorsOf(await domainProblems(missingRender, 'workflow', MACRO))).toEqual([])
      const { canvas } = await openEditable('workspace-npqs', 'npqs', MACRO, { edit: missingRender })
      const task = node(canvas, 'TASK review_application')
      await waitFor(() =>
        expect(task).toHaveAccessibleDescription(/task template\W+npqs-visual-sample-draw--review\W+has 1 error/i),
      )
      expect(problemsCount()).toMatch(/^No problems$/i)
    },
    UI,
  )
})

describe('AT-14: problems update live', () => {
  it(
    'AT-14: deleting START start lists the no-START error without a save; undo empties the panel',
    async () => {
      const { user, canvas, calls } = await openEditable('workspace-npqs', 'npqs', MACRO)
      await waitFor(() => expect(problemsCount()).toMatch(/^No problems$/i))
      const panel = await openProblems(user)
      expect(problemButtons(panel)).toHaveLength(0)

      node(canvas, 'START start').focus()
      await user.keyboard('{Delete}')
      await waitFor(() =>
        expect(drawnNodes(canvas).map((n) => n.getAttribute('aria-label'))).not.toContain('START start'),
      )
      await waitFor(async () =>
        expect(problemNames(await openProblems(user)).join('\n')).toMatch(/^Error:.*no START node/m),
      )
      expect(problemsCount()).toMatch(/^1 error$/)

      node(canvas, 'END end').focus()
      await pressUndo(user)
      await waitForNodes(canvas, 'START start')
      await waitFor(async () => expect(problemButtons(await openProblems(user))).toHaveLength(0))
      expect(problemsCount()).toMatch(/^No problems$/i)
      expect(calls).toHaveLength(0)
    },
    UI,
  )
})

describe('AT-15: the save gate', () => {
  it(
    'AT-15: (1) a warning saves and stays listed; (2) no START is refused with the panel open and no applyChange; (3) undo, rename, save',
    async () => {
      const { user, canvas, calls } = await openEditable('workspace-npqs-apply', 'tnsw', 'npqs-apply-phyto-cert')

      // (1) An extra out-edge from applicant_submission: a warning only.
      await selectNode(user, canvas, 'TASK applicant_submission')
      await user.type(await findField('Add edge to'), 'end')
      await user.click(within(inspector()).getByRole('button', { name: 'Add edge' }))
      await pressSave(user)
      await waitFor(() => expect(calls).toHaveLength(1))
      const first = JSON.parse(writtenText(calls[0], APPLY_WF)) as { edges: { source_id: string; target_id: string }[] }
      expect(first.edges.filter((e) => e.source_id === 'applicant_submission').map((e) => e.target_id)).toEqual([
        'officer_review',
        'end',
      ])
      await waitFor(() => expect(showsDirty()).toBe(false))
      let panel = await openProblems(user)
      expect(problemNames(panel).filter((n) => /^Warning:/.test(n) && /applicant_submission/.test(n))).toHaveLength(1)
      expect(problemNames(panel).filter((n) => /^Error:/.test(n))).toEqual([])

      // (2) Deleting START start: refused, the panel opens on the no-START error, nothing is applied.
      node(canvas, 'START start').focus()
      await user.keyboard('{Delete}')
      await waitFor(() =>
        expect(drawnNodes(canvas).map((n) => n.getAttribute('aria-label'))).not.toContain('START start'),
      )
      await pressSave(user)
      await waitFor(() => expect(alertText()).toMatch(/no START node/))
      // The refusal opens the Problems tab on its first blocking problem.
      await waitFor(() => expect(problemsTabSelected()).toBe(true))
      panel = screen.getByRole('region', { name: 'Problems' })
      const noStart = problemButtons(panel).filter((b) =>
        /no START node/.test(b.getAttribute('aria-label') ?? textOf(b)),
      )
      expect(noStart).toHaveLength(1)
      await waitFor(() => expect(document.activeElement).toBe(noStart[0]))
      expect(calls).toHaveLength(1)
      expect(showsDirty()).toBe(true)

      // (3) Undo the delete, rename the workflow, save.
      node(canvas, 'END end').focus()
      await pressUndo(user)
      await waitForNodes(canvas, 'START start')
      await clearSelection(user, canvas, 'START start')
      await commitField(user, 'Workflow name', 'Renamed after the refusal')
      await pressSave(user)
      await waitFor(() => expect(calls).toHaveLength(2))
      const third = JSON.parse(writtenText(calls[1], APPLY_WF)) as { name: string; nodes: { id: string }[] }
      expect(third.name).toBe('Renamed after the refusal')
      expect(third.nodes.map((n) => n.id)).toContain('start')
    },
    UI,
  )
})

describe('AT-N1: validation never writes or blocks viewing', () => {
  it('AT-N1: AT-3’s and AT-10’s broken variants open, list their problems and activate them; applyChange is never called', async () => {
    // AT-3's variant: the macro with a dangling edge.
    {
      const { user, canvas, calls } = await openEditable('workspace-npqs', 'npqs', MACRO, { edit: danglingE2 })
      const count = problemButtons(await openProblems(user)).length
      expect(count).toBeGreaterThan(0)
      for (let i = 0; i < count; i++) await user.click(problemButtons(await openProblems(user))[i])
      expect(drawnNodes(canvas)).toHaveLength(3)
      expect(textOf(document.body)).not.toMatch(SCREEN_CRASH)
      expect(calls).toHaveLength(0)
      resetApp()
    }

    // AT-10's variants, each in the review task view (the task template, step templates and render config in scope).
    const variants: [string, (f: Files) => void, string][] = [
      [
        '(a) empty role',
        (f) => rewrite(f, NPQS_TASK_TEMPLATE, (v) => ((v.read as Obj).roles = ['officer', ''])),
        NPQS_TASK_TEMPLATE,
      ],
      ['(b) missing render config', missingRender, NPQS_TASK_TEMPLATE],
      ['(c) no service_id', noServiceId, NPQS_NOTIFY],
      [
        '(d) projector CHART',
        (f) => rewrite(f, NPQS_RENDER, (v) => (((v.sections as Obj).status_message as Obj).projector = 'CHART')),
        NPQS_RENDER,
      ],
      [
        '(e) order $ref to no layout',
        (f) =>
          rewrite(
            f,
            NPQS_RENDER,
            (v) =>
              (v.states = { PENDING_USER: { actions: [{ command: 'submit' }], order: { $ref: '#/layouts/none' } } }),
          ),
        NPQS_RENDER,
      ],
    ]
    for (const [name, edit, path] of variants) {
      const { workspace } = await loadFixture('workspace-npqs', edit)
      const expected = validateArtifacts(workspace, checkedRefs(workspace)).filter((p) => p.path === path)
      expect(expected.length, name).toBeGreaterThan(0)

      const app = await openSpied('workspace-npqs', 'npqs', edit)
      const { canvas } = await openReviewTask(app.user)
      const panel = await openProblems(app.user)
      const names = problemNames(panel)
      for (const p of expected) {
        expect(
          names.some((n) => n.includes(p.message) && n.includes(path)),
          `${name}: ${p.message}`,
        ).toBe(true)
      }
      for (let i = 0; i < names.length; i++) await app.user.click(problemButtons(await openProblems(app.user))[i])
      expect(drawnNodes(canvas).length, name).toBeGreaterThan(0)
      expect(textOf(document.body), name).not.toMatch(SCREEN_CRASH)
      expect(app.calls, name).toHaveLength(0)
      resetApp()
    }
  }, 90_000)
})

describe('AT-N2: an error elsewhere doesn’t block an unrelated save', () => {
  it(
    'AT-N2: with the notify step broken, moving a node and renaming the review workflow saves; api_call keeps the step’s marker',
    async () => {
      const behind = /step template\W+npqs-sample-draw--notify-decision\W+has 1 error/i
      const { user, canvas, calls } = await openEditable('workspace-npqs', 'npqs', REVIEW, { edit: noServiceId })
      await waitFor(() => expect(node(canvas, 'TASK api_call')).toHaveAccessibleDescription(behind))

      const at = centreOf(node(canvas, 'START start'))
      node(canvas, 'START start').focus()
      await user.keyboard(altArrow('ArrowDown'))
      await waitFor(() => expect(centreOf(node(canvas, 'START start'))).toEqual({ x: at.x, y: at.y + 10 }))
      await clearSelection(user, canvas, 'START start')
      await commitField(user, 'Workflow name', 'Renamed review')
      await user.click(toolbarButton('Save'))
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(writtenPaths(calls[0])).toEqual([REVIEW_LAYOUT, NPQS_REVIEW_WF].sort())
      expect((JSON.parse(writtenText(calls[0], NPQS_REVIEW_WF)) as { name: string }).name).toBe('Renamed review')
      expect(alertText()).not.toMatch(/not saved/i)
      await waitFor(() => expect(showsDirty()).toBe(false))
      expect(node(canvas, 'TASK api_call')).toHaveAccessibleDescription(behind)
    },
    UI,
  )
})

describe('AT-N3: a layout-only save is never blocked', () => {
  it(
    'AT-N3: AT-3’s variant: moving start and saving writes only the layout; workflow.json is unchanged; the error stays listed',
    async () => {
      const { user, canvas, store, calls, files } = await openEditable('workspace-npqs', 'npqs', MACRO, {
        edit: danglingE2,
      })
      const at = centreOf(node(canvas, 'START start'))
      node(canvas, 'START start').focus()
      await user.keyboard(altArrow('ArrowRight'))
      await waitFor(() => expect(centreOf(node(canvas, 'START start'))).toEqual({ x: at.x + 10, y: at.y }))
      await user.click(toolbarButton('Save'))
      await waitFor(() => expect(calls).toHaveLength(1))
      expect(writtenPaths(calls[0])).toEqual([LAYOUT])
      expect(store.files()[NPQS_WF]).toBe(files[NPQS_WF])
      await waitFor(() => expect(showsDirty()).toBe(false))
      expect(problemsCount()).toMatch(/^1 error$/)
      const panel = await openProblems(user)
      expect(problemNames(panel).filter((n) => /^Error:/.test(n) && /\bfinish\b/.test(n))).toHaveLength(1)
    },
    UI,
  )
})

describe('Decision: the dangling edge’s DOM contract', () => {
  it(
    'Decision: e2 → finish draws a placeholder "missing node finish" without a centre, skipped by Tab, and an edge anchored at review_application',
    async () => {
      const { canvas } = await openEditable('workspace-npqs', 'npqs', MACRO, { edit: danglingE2 })
      const e2 = danglingEdge(canvas, 'e2')
      expect(e2.getAttribute('data-dangling-end')).toBe('target')
      expect(e2.getAttribute('data-anchor')).toBe('review_application')
      expect(e2.hasAttribute('data-source')).toBe(false)
      expect(e2.hasAttribute('data-target')).toBe(false)

      const ghosts = [...canvas.querySelectorAll<HTMLElement>('[data-missing-node]')]
      expect(ghosts).toHaveLength(1)
      expect(ghosts[0].getAttribute('data-missing-node')).toBe('finish')
      expect(ghosts[0].getAttribute('aria-label')).toBe('missing node finish')
      expect(ghosts[0].hasAttribute('data-x')).toBe(false)
      expect(ghosts[0].hasAttribute('data-y')).toBe(false)
      expect(ghosts[0].getAttribute('tabindex')).toBe('-1')
    },
    UI,
  )
})

describe('Decision: problems inside a collapsed region', () => {
  const NPQS_MACRO = 'npqs-export-phytosanitary-reg'
  const LAB_MEMBERS = [
    'lab_result_split',
    'lab_result_join',
    'n4_0b_lab_resubmit_draw',
    'n4_0c_lab_resubmit_officer_draw',
    'n2_1b_lab_resubmit_test',
  ]
  const HIDDEN = LAB_MEMBERS.filter((id) => id !== 'lab_result_split')

  /** The macro's problems as the validator reports them (the partial fixture's TASK templates are missing). */
  async function macroProblems(): Promise<Problem[]> {
    const { workspace } = await loadFixture('workspace-tnsw-macros')
    return validateArtifacts(workspace, [refOf(workspace, 'tnsw', 'workflow', NPQS_MACRO)])
  }

  /** Opens the macro in the editor and collapses lab_result_split's region from the split's inspector. */
  async function openCollapsed() {
    const app = await openEditable('workspace-tnsw-macros', 'tnsw', NPQS_MACRO, {
      firstNode: 'GATEWAY lab_result_split',
      expandAll: true,
    })
    await selectNode(app.user, app.canvas, 'GATEWAY lab_result_split')
    if (!/true/.test(screen.queryByRole('tab', { name: 'Selection' })?.getAttribute('aria-selected') ?? 'true'))
      choosePanelTab('Selection')
    await app.user.click(await within(inspector()).findByRole('button', { name: 'Collapse region' }, { timeout: 3000 }))
    const box = await waitFor(
      () => {
        const found = app.canvas.querySelector<HTMLElement>('[data-region="lab_result_split"]')
        expect(found, 'region box lab_result_split').not.toBeNull()
        return found!
      },
      { timeout: 3000 },
    )
    const drawn = drawnNodes(app.canvas).map((n) => n.getAttribute('aria-label') ?? '')
    expect(drawn).not.toContain('TASK n4_0b_lab_resubmit_draw')
    return { ...app, box }
  }

  it(
    'Decision: the hidden nodes’ markers roll up onto the region box, with their error count',
    async () => {
      const hiddenErrors = errorsOf(await macroProblems()).filter(
        (p) => p.nodeId !== undefined && HIDDEN.includes(p.nodeId),
      )
      expect(hiddenErrors.length).toBeGreaterThan(0)
      const { box, calls } = await openCollapsed()
      const count = new RegExp(`(^|[^\\d])${hiddenErrors.length} errors?\\b`)
      await waitFor(() => expect(box).toHaveAccessibleDescription(count))
      expect(calls).toHaveLength(0)
    },
    UI,
  )

  it(
    'Decision: activating a problem on a hidden node expands its region, selects and centres the node, and keeps the Problems tab',
    async () => {
      const target = errorsOf(await macroProblems()).find((p) => p.nodeId === 'n4_0b_lab_resubmit_draw')
      expect(target, 'an error on n4_0b_lab_resubmit_draw').toBeDefined()
      const { user, canvas, calls } = await openCollapsed()

      const panel = await openProblems(user)
      const button = problemButtons(panel).filter((b) => {
        const name = b.getAttribute('aria-label') ?? textOf(b)
        return /^Error:/.test(name) && name.includes(target!.message) && name.includes('n4_0b_lab_resubmit_draw')
      })
      expect(button).toHaveLength(1)
      await user.click(button[0])

      await waitForNodes(canvas, 'TASK n4_0b_lab_resubmit_draw')
      expect(canvas.querySelector('[data-region="lab_result_split"]')).toBeNull()
      await waitFor(() => expect(node(canvas, 'TASK n4_0b_lab_resubmit_draw')).toHaveClass('selected'))
      await waitFor(() => {
        const view = viewportOf(canvas)
        const c = centreOf(node(canvas, 'TASK n4_0b_lab_resubmit_draw'))
        expect(Math.abs(c.x * view.zoom + view.x - WIDTH / 2)).toBeLessThan(2)
        expect(Math.abs(c.y * view.zoom + view.y - HEIGHT / 2)).toBeLessThan(2)
      })
      expect(viewportOf(canvas).zoom).toBe(1)
      expect(problemsTabSelected()).toBe(true)
      expect(calls).toHaveLength(0)
    },
    UI,
  )
})
