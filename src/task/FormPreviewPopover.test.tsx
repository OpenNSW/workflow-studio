// The inline form preview at the places a form id is a reference link.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there). Only the StudioClient is faked.
import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { referenceAt } from '@/domain/drilldown'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact } from '@/domain/workspace'
import { ReferenceLink } from '@/task/ReferenceLink'
import { findStepSection, openReviewTask } from '@/test/acceptance/drilldownApp'
import { loadFixture, renderOpenedApp } from '@/test/acceptance/canvasApp'
import { spyStore } from '@/test/acceptance/spyStore'

const UI = 30_000
const FORM = 'npqs-visual-sample-draw--officer-draw-form'
const RENDER = { bundle: 'npqs', kind: 'generic_template', id: 'npqs-visual-sample-draw--review:render', version: '' }
const SECTION = '/sections/officer_review/templateId'

async function formLink() {
  const { workspace } = await loadFixture('workspace-npqs')
  const render = findArtifact(workspace, RENDER)!
  const index = buildReferenceIndex(workspace)
  const reference =
    referenceAt(index, render.ref, SECTION) ?? index.outgoing(render.ref).find((r) => r.targetId === FORM)
  return { workspace, reference: reference! }
}

describe('ReferenceLink to a form', () => {
  it('previews the form in a popover, which takes input and opens the form screen', async () => {
    const { workspace, reference } = await formLink()
    const onOpen = vi.fn()
    render(
      <Theme>
        <ReferenceLink workspace={workspace} reference={reference} value={FORM} onOpen={onOpen} openButton={false} />
      </Theme>,
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: `Preview form ${FORM}` }))
    const popover = await screen.findByRole('dialog', { name: `Preview of form ${FORM}` })
    expect(within(popover).getByText('Record Sample Drawn At Site (Visual Inspection)')).toBeInTheDocument()
    const comments = await within(popover).findByLabelText(/^Sample Collection Observations/, undefined, {
      timeout: 10_000,
    })
    await user.type(comments, 'hello')
    expect(comments).toHaveValue('hello')
    await user.click(within(popover).getByRole('button', { name: 'Open form' }))
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ screen: 'template' }))
    expect(onOpen.mock.lastCall?.[0]).toMatchObject({ ref: { kind: 'generic_template', id: FORM } })
  })

  it('makes the form’s title a link to the form screen, with the id in its description', async () => {
    const { workspace, reference } = await formLink()
    const onOpen = vi.fn()
    render(
      <Theme>
        <ReferenceLink workspace={workspace} reference={reference} value={FORM} onOpen={onOpen} />
      </Theme>,
    )
    const link = screen.getByRole('button', { name: 'Record Sample Drawn At Site (Visual Inspection)' })
    expect(link).toHaveAccessibleDescription(new RegExp(`^${FORM} · resolved · generic_template`))
    await userEvent.setup().click(link)
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ screen: 'template' }))
  })

  it('offers no preview for a link to something that isn’t a form', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const task = findArtifact(workspace, { ...RENDER, kind: 'task_template', id: 'npqs-visual-sample-draw--review' })!
    const reference = referenceAt(buildReferenceIndex(workspace), task.ref, '/render_config_id')
    render(
      <Theme>
        <ReferenceLink workspace={workspace} reference={reference} value="x" onOpen={vi.fn()} />
      </Theme>,
    )
    expect(screen.queryByRole('button', { name: /^Preview form/ })).toBeNull()
  })
})

describe('inline form previews in the task view', () => {
  it(
    'previews the form a step names, from the step inspector, without leaving the task or writing anything',
    async () => {
      const { store: inner } = await loadFixture('workspace-npqs')
      const { store, calls } = spyStore(inner)
      const { user } = await renderOpenedApp(store, 'npqs')
      const { canvas } = await openReviewTask(user)
      await user.click(canvas.querySelector<HTMLElement>('[aria-label="TASK userform"]')!)
      const step = await findStepSection()
      await user.click(within(step).getByRole('button', { name: `Preview form ${FORM}` }))
      const popover = await screen.findByRole('dialog', { name: `Preview of form ${FORM}` })
      const date = await within(popover).findByLabelText(/^Date Sample Drawn/, undefined, { timeout: 10_000 })
      expect(date).toBeEnabled()
      expect(step).toBeInTheDocument()
      expect(screen.queryByRole('form', { name: `Form ${FORM}` })).toBeNull()
      expect(calls).toEqual([])
    },
    UI,
  )

  it(
    'previews a render config section’s form from the task panel',
    async () => {
      const { store } = await loadFixture('workspace-npqs')
      const { user } = await renderOpenedApp(store, 'npqs')
      const { panel } = await openReviewTask(user)
      const buttons = within(panel).getAllByRole('button', { name: /^Preview form / })
      expect(buttons.map((b) => b.getAttribute('aria-label'))).toContain(`Preview form ${FORM}`)
    },
    UI,
  )
})
