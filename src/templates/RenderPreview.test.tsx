import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { JsonValue } from '@/domain/json/parse'
import { summarizeRenderConfig, type RenderSummary } from '@/domain/renderSummary'
import { loadFixture } from '@/test/acceptance/canvasApp'
import { RenderPreview } from '@/templates/RenderPreview'

const FORM = 'npqs-visual-sample-draw--officer-draw-form'
const MARKDOWN = 'npqs-sample-draw--submission-view'

async function show(config: JsonValue, states = ['PENDING_USER', 'COMPLETED']) {
  const { workspace } = await loadFixture('workspace-npqs')
  const summary = summarizeRenderConfig(config) as RenderSummary
  render(
    <Theme>
      <RenderPreview workspace={workspace} bundle="npqs" summary={summary} states={states} />
    </Theme>,
  )
  return { workspace, user: userEvent.setup(), preview: screen.getByRole('region', { name: 'Preview' }) }
}

const config = (sections: JsonValue, extra: { [k: string]: JsonValue } = {}): JsonValue => ({
  sections,
  states: { PENDING_USER: { actions: [{ command: 'go' }] } },
  ...extra,
})

describe('RenderPreview', () => {
  it('starts on PENDING_USER and lets the state be chosen', async () => {
    const { user, preview } = await show(
      config({
        a: { projector: 'RAW', title: 'Always' },
        b: { projector: 'RAW', visibleWhen: { states: ['COMPLETED'] } },
      }),
    )
    const select = within(preview).getByLabelText<HTMLSelectElement>('Preview state')
    expect(select.value).toBe('PENDING_USER')
    expect(within(preview).queryByRole('article', { name: 'b' })).toBeNull()
    await user.selectOptions(select, 'COMPLETED')
    expect(within(preview).getByRole('article', { name: 'b' })).toBeInTheDocument()
  })

  it('shows a handle as a button only when the state allows its command', async () => {
    const { preview } = await show(
      config({
        a: {
          projector: 'RAW',
          handles: [
            { command: 'go', label: 'Go on', element: 'primary_action' },
            { command: 'no', label: 'Nope' },
          ],
        },
      }),
    )
    const article = within(preview).getByRole('article', { name: 'a' })
    expect(within(article).getByRole('button', { name: 'Go on' })).toBeInTheDocument()
    expect(within(article).queryByRole('button', { name: 'Nope' })).toBeNull()
  })

  it('marks a section that waits for a data key or a claim', async () => {
    const { preview } = await show(
      config({ a: { projector: 'RAW', visibleWhen: { requireDataKey: 'k', requireClaim: 'role:officer' } } }),
    )
    const article = within(preview).getByRole('article', { name: 'a' })
    expect(article).toHaveTextContent('needs data key: k')
    expect(article).toHaveTextContent('needs claim: role:officer')
  })

  it('draws a form read-only when the state allows no button, and editable when it allows one', async () => {
    const { preview } = await show(
      config({
        edit: { projector: 'FORM', templateId: FORM, handles: [{ command: 'go', label: 'Go' }] },
      }),
    )
    const field = await within(preview).findByLabelText(/^Date Sample Drawn/, undefined, { timeout: 10_000 })
    expect((field as HTMLInputElement).disabled).toBe(false)
  }, 20_000)

  it('draws a form with every control disabled when the state allows no button', async () => {
    const { preview } = await show(config({ view: { projector: 'FORM', templateId: FORM } }))
    const field = await within(preview).findByLabelText(/^Date Sample Drawn/, undefined, { timeout: 10_000 })
    expect((field as HTMLInputElement).disabled).toBe(true)
  }, 20_000)

  it('shows markdown as written', async () => {
    const { preview } = await show(config({ m: { projector: 'MARKDOWN', templateId: MARKDOWN } }))
    expect(within(preview).getByRole('article', { name: 'm' })).toHaveTextContent(/aren’t filled in/)
  })

  it('says why a section cannot be drawn', async () => {
    const { preview } = await show(
      config({
        missing: { projector: 'FORM', templateId: 'nope' },
        none: { projector: 'FORM' },
        host: { projector: 'HOST_ONLY' },
        raw: { projector: 'RAW' },
      }),
    )
    expect(within(preview).getByRole('article', { name: 'missing' })).toHaveTextContent('template not found: nope')
    expect(within(preview).getByRole('article', { name: 'none' })).toHaveTextContent('no templateId')
    expect(within(preview).getByRole('article', { name: 'host' })).toHaveTextContent("not core's")
    expect(within(preview).getByRole('article', { name: 'raw' })).toHaveTextContent('no template to preview')
  })

  it('says core fails to render a state with a bad layout', async () => {
    const { preview } = await show(
      config({ a: { projector: 'RAW' } }, { states: { PENDING_USER: { order: { $ref: '#/layouts/nope' } } } }),
    )
    expect(preview).toHaveTextContent('core fails to render this state')
  })

  it('says when no section is visible in any state, with no state to choose', async () => {
    const { preview } = await show(config({}))
    expect(preview).toHaveTextContent('No section is visible in any state')
    expect(within(preview).queryByLabelText('Preview state')).toBeNull()
  })

  it('offers only the states where a section shows', async () => {
    const { preview } = await show(config({ b: { projector: 'RAW', visibleWhen: { states: ['COMPLETED'] } } }), [
      'PENDING_USER',
      'COMPLETED',
      'CANCELLED',
    ])
    const select = within(preview).getByLabelText<HTMLSelectElement>('Preview state')
    expect([...select.options].map((o) => o.value)).toEqual(['COMPLETED'])
    expect(within(preview).getByRole('article', { name: 'b' })).toBeInTheDocument()
  })
})
