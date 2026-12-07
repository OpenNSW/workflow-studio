// #21b ledger rows F6, F17 (task side), F18, F19, F24 (render config) and "#6 template screen": the inspector, the task
// panel and the template screen, seen through the app over a memory store; only the StudioClient is faked (and the
// clipboard, which jsdom lacks; user-event's stub is spied on).
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there); some cases edit a file in memory first (noted).
import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { findArtifact } from '@/domain/workspace'
import {
  inspector,
  loadFixture,
  node,
  openWorkflow,
  renderOpenedApp,
  textOf,
  waitForNodes,
} from '@/test/acceptance/canvasApp'
import { findStepSection, openReviewTask } from '@/test/acceptance/drilldownApp'
import { openTaskTemplateEditor } from '@/test/acceptance/templateApp'

const MACRO = 'npqs_visual_sample_draw'
const MACRO_WF = 'npqs/npqs_visual_sample_draw/workflow.json'
const TEMPLATE = 'npqs/npqs_visual_sample_draw/task_template.json'
const TEMPLATE_ID = 'npqs-visual-sample-draw--review'
const REVIEW_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'
const RENDER = 'npqs/npqs_visual_sample_draw/render.json'
const RENDER_ID = 'npqs-visual-sample-draw--review:render'
const UI = 20_000

/** The texts of a container's field labels (Radix DataList labels), white space collapsed. */
const labelsIn = (container: HTMLElement): string[] =>
  [...container.querySelectorAll<HTMLElement>('.rt-DataListLabel')].map((l) => textOf(l))

/** The one element whose `title` is `path` and whose text (PathText) or accessible name (a file button) holds it. */
function pathElement(container: HTMLElement, path: string): HTMLElement {
  const found = [...container.querySelectorAll<HTMLElement>('[title]')].filter(
    (el) =>
      el.getAttribute('title') === path &&
      ((el.textContent ?? '').trim() === path || (el.getAttribute('aria-label') ?? '').includes(path)),
  )
  expect(found.length, `an element titled ${path} that shows it`).toBeGreaterThanOrEqual(1)
  return found[0]
}

const taskRegion = (panel: HTMLElement): HTMLElement => within(panel).getByRole('region', { name: 'Task template' })
const renderRegion = (panel: HTMLElement): HTMLElement => within(panel).getByRole('region', { name: 'Render config' })

describe('F6: human labels with key hints, link chips and closed Other fields', () => {
  it(
    'F6: the task template shows its id in its header and lists Type, Claimable, Roles, Workflow and Render config, each with its key',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      const labels = labelsIn(taskRegion(panel))
      expect(within(taskRegion(panel)).getByRole('button', { name: `Copy id ${TEMPLATE_ID}` })).toBeInTheDocument()
      for (const expected of [
        /^Type\W+type$/,
        /^Claimable\W+claimable$/,
        /^Roles\b/,
        /^Workflow\W+workflow_id$/,
        /^Render config\W+render_config_id$/,
      ])
        expect(
          labels.some((l) => expected.test(l)),
          `a label ${String(expected)} in ${JSON.stringify(labels)}`,
        ).toBe(true)
    },
    UI,
  )

  it(
    'F6: a resolved link reads "resolved · <kind> · <path>"',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      const text = textOf(taskRegion(panel))
      expect(text).toMatch(/resolved\s*·\s*workflow\s*·\s*npqs\/npqs_visual_sample_draw\/review_workflow\.json/)
      expect(text).toMatch(/resolved\s*·\s*generic_template\s*·\s*npqs\/npqs_visual_sample_draw\/render\.json/)
      expect(text).not.toMatch(/resolved as a/)
    },
    UI,
  )

  it(
    'F6: fields the studio doesn’t model sit in a closed <details> whose summary is "Other fields"',
    async () => {
      // Edit: the task template gains an unknown member `x_note`.
      const { store } = await loadFixture('workspace-npqs', (files) => {
        files[TEMPLATE] = files[TEMPLATE].replace('"claimable": true,', '"claimable": true,\n  "x_note": "kept",')
        expect(files[TEMPLATE]).toContain('x_note')
      })
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      const region = taskRegion(panel)
      const details = [...region.querySelectorAll('details')].filter((d) => {
        const summary = d.querySelector(':scope > summary')
        return summary !== null && textOf(summary) === 'Other fields'
      })
      expect(details).toHaveLength(1)
      expect(details[0].open).toBe(false)
      expect(textOf(details[0])).toMatch(/x_note\W+kept/)
    },
    UI,
  )

  it(
    'F6: the step inspector labels its plugin "Plugin" (task_type) and its namespace "Writes to" (output_namespace)',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { canvas } = await openReviewTask(user)
      await user.click(node(canvas, 'TASK userform'))
      const labels = labelsIn(await findStepSection())
      expect(
        labels.some((l) => /^Plugin\W+task_type$/.test(l)),
        JSON.stringify(labels),
      ).toBe(true)
      expect(
        labels.some((l) => /^Writes to\W+output_namespace$/.test(l)),
        JSON.stringify(labels),
      ).toBe(true)
    },
    UI,
  )
})

describe('F17: a render config that fails to load (task side)', () => {
  it(
    'F17: its error is said once, in a red callout as a sentence with the raw text under Details; the link says only "failed to load"',
    async () => {
      // Edit: render.json cut to its first 6 lines (invalid JSON).
      const { store, workspace } = await loadFixture('workspace-npqs', (files) => {
        files[RENDER] = files[RENDER].split('\n').slice(0, 6).join('\n')
      })
      const broken = findArtifact(workspace, { bundle: 'npqs', kind: 'generic_template', id: RENDER_ID, version: '' })
      const raw = broken!.loadError!.message
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)

      const template = textOf(taskRegion(panel))
      expect(template).toMatch(new RegExp(`${RENDER_ID.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^]*failed to load`))
      expect(template).not.toContain(raw)

      // The raw parser text appears once in the whole panel: under Details.
      expect(textOf(panel).split(raw).length - 1).toBe(1)

      const callouts = [...panel.querySelectorAll<HTMLElement>('.rt-CalloutRoot')].filter((c) =>
        /This file isn['’]t valid JSON/.test(textOf(c)),
      )
      expect(callouts).toHaveLength(1)
      expect(callouts[0].getAttribute('data-accent-color')).toBe('red')
      const details = callouts[0].querySelector('details')
      expect(details).not.toBeNull()
      expect(textOf(details!.querySelector('summary')!)).toBe('Details')
      expect(textOf(details!)).toContain(raw)
      expect(
        [...panel.querySelectorAll<HTMLElement>('.rt-CalloutRoot[data-accent-color="amber"]')].filter((c) =>
          textOf(c).includes(raw),
        ),
      ).toHaveLength(0)
    },
    UI,
  )
})

describe('F18: the render config summary in plain words', () => {
  it(
    'F18: section titles are not code; fields read Template, Shows, Data key, Shown when and Buttons with their keys; handles are outline chips',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      const summary = renderRegion(panel)
      for (const key of ['submission_view', 'review_form', 'status_message']) {
        const item = within(summary).getByRole('listitem', { name: key })
        const asCode = [...item.querySelectorAll('code')].filter((c) => textOf(c) === key)
        expect(asCode, `section title ${key} in <code>`).toHaveLength(0)
      }
      const text = textOf(summary)
      expect(text).toMatch(/Shown when\W*visible/)
      expect(text).toMatch(/Template\W*templateId/)
      expect(text).toMatch(/Shows\W*projector/)
      expect(text).toMatch(/Data key\W*dataKey/)
      expect(text).toMatch(/Buttons\W*handles/)

      const review = within(summary).getByRole('listitem', { name: 'review_form' })
      const chips = [...review.querySelectorAll<HTMLElement>('.rt-Badge')].filter((b) => textOf(b).includes('submit'))
      expect(chips.length).toBeGreaterThanOrEqual(1)
      expect(chips[0].className).toMatch(/rt-variant-outline/)
    },
    UI,
  )
})

describe('F24: the render config’s Other fields leave out id', () => {
  it(
    'F24: no field labelled id in the render config summary',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      const summary = renderRegion(panel)
      expect(labelsIn(summary).filter((l) => /^id\b/i.test(l))).toEqual([])
      expect(textOf(summary)).not.toMatch(/Other fields[^]*\bid\W+npqs-visual-sample-draw--review:render/)
    },
    UI,
  )
})

describe('F19: paths keep the file name visible and can be copied', () => {
  it(
    'F19: the workflow inspector has no break-all, shows its path titled with the path, and "Copy path" copies it',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
      const canvas = await openWorkflow(user, MACRO)
      await waitForNodes(canvas, 'TASK review_application')
      await waitFor(() => expect(textOf(inspector())).toContain(MACRO_WF))

      const panel = inspector()
      expect(panel.querySelectorAll('.break-all')).toHaveLength(0)
      pathElement(panel, MACRO_WF)
      await user.click(within(panel).getByRole('button', { name: 'Copy path' }))
      expect(writeText).toHaveBeenCalledWith(MACRO_WF)

      await user.click(node(canvas, 'TASK review_application'))
      await waitFor(() => expect(textOf(inspector())).toContain('review_application'))
      expect(inspector().querySelectorAll('.break-all')).toHaveLength(0)
      writeText.mockRestore()
    },
    UI,
  )

  it(
    'F19: the task panel has no break-all, and its template and render config paths are titled with the path',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      expect(panel.querySelectorAll('.break-all')).toHaveLength(0)
      pathElement(panel, TEMPLATE)
      pathElement(panel, RENDER)
      expect(textOf(panel)).toContain(REVIEW_WF)
    },
    UI,
  )
})

describe('#6 template screen: the shared header and paths', () => {
  it(
    '#6 template screen: the task template editor has the banner with the Theme radiogroup and its path titled with the path',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      await openTaskTemplateEditor(user, panel, TEMPLATE_ID)
      const banners = screen
        .getAllByRole('banner')
        .filter((b) => within(b).queryByRole('radiogroup', { name: 'Theme' }) !== null)
      expect(banners).toHaveLength(1)
      expect(within(banners[0]).getByText('Workflow Studio')).toBeInTheDocument()
      pathElement(document.body, TEMPLATE)
    },
    UI,
  )
})
