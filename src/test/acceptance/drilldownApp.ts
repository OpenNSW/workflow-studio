// Helpers for #3's task drill-down acceptance tests. They build on canvasApp.tsx: the app over a memory store holding a
// fixture, with only the StudioClient faked.
import { expect, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { breadcrumb, findCanvas, inspector, node, openWorkflow, textOf, waitForNodes, type User } from './canvasApp'

/** The task view's side panel, `<aside aria-label="Task">`. */
export function findTaskPanel(): Promise<HTMLElement> {
  return screen.findByRole('complementary', { name: 'Task' }, { timeout: 3000 })
}

export function queryTaskPanel(): HTMLElement | null {
  return screen.queryByRole('complementary', { name: 'Task' })
}

/** The step template section of the inspector, `<section aria-label="Step template">`. */
export function findStepSection(): Promise<HTMLElement> {
  return within(inspector()).findByRole('region', { name: 'Step template' }, { timeout: 3000 })
}

/** The breadcrumb's crumbs by their id label (`data-crumb`), joined by " › ". */
export function trail(): string {
  return [...breadcrumb().querySelectorAll('[data-crumb]')].map((e) => e.getAttribute('data-crumb')).join(' › ')
}

/** The button inside the one crumb whose `data-crumb` is `label`. */
export function crumbButton(label: string): HTMLElement {
  const crumbs = [...breadcrumb().querySelectorAll<HTMLElement>('[data-crumb]')].filter(
    (e) => e.getAttribute('data-crumb') === label,
  )
  expect(crumbs, `one crumb ${label}`).toHaveLength(1)
  const buttons = within(crumbs[0]).getAllByRole('button')
  expect(buttons, `one button in crumb ${label}`).toHaveLength(1)
  return buttons[0]
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A trail regex: each crumb in order, separated by "›", with free white space. */
export function trailPattern(crumbs: string[], { anchorStart = true } = {}): RegExp {
  const body = crumbs.map((c) => escape(c).replace(/ /g, '\\s*')).join('\\s*›\\s*')
  return new RegExp(`${anchorStart ? '^' : '›\\s*'}${body}$`)
}

/**
 * The innermost table row or list item whose text starts with `name` (a field name such as `service_id`, which must not
 * match `service_workflow_id`).
 */
export function rowFor(container: HTMLElement, name: string): HTMLElement {
  const starts = new RegExp(`^${escape(name)}(?![\\w-])`)
  const rows = [...container.querySelectorAll<HTMLElement>('tr, [role="row"], li')].filter((el) =>
    starts.test(textOf(el)),
  )
  const innermost = rows.filter((el) => !rows.some((other) => other !== el && el.contains(other)))
  expect(innermost, `one row for ${name}`).toHaveLength(1)
  return innermost[0]
}

/** True when `a` comes before `b` in document order. */
export function before(a: Node, b: Node): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
}

/**
 * Records `console.error` calls that carry an Error, as React logs an error thrown while rendering. Call `restore()`
 * at the end of the test.
 */
export function watchRenderErrors(): { thrown: () => unknown[]; restore: () => void } {
  const spy = vi.spyOn(console, 'error')
  return {
    thrown: () => spy.mock.calls.flat().filter((arg) => arg instanceof Error),
    restore: () => spy.mockRestore(),
  }
}

/** The error boundary's text; never expected in these tests. */
export const SCREEN_CRASH = /couldn’t load|couldn't load|something went wrong/i

/** The inspector's "Open task" button. */
export function openTaskButton(container: HTMLElement = inspector()): HTMLElement {
  return within(container).getByRole('button', { name: /^Open task\b/ })
}

/**
 * From the bundle list of workspace-npqs: opens `npqs_visual_sample_draw`, selects `TASK review_application` and
 * activates "Open task". Returns the task panel and the task-level canvas, once its first node is drawn.
 */
export async function openReviewTask(user: User): Promise<{ panel: HTMLElement; canvas: HTMLElement }> {
  const macro = await openWorkflow(user, 'npqs_visual_sample_draw')
  await waitForNodes(macro, 'TASK review_application')
  await user.click(node(macro, 'TASK review_application'))
  await user.click(openTaskButton())
  const panel = await findTaskPanel()
  const canvas = await findCanvas()
  await waitForNodes(canvas, 'TASK userform')
  return { panel, canvas }
}
