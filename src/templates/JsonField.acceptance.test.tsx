// Carried from #6's review 2. JsonField decides whether its text is uncommitted by comparing what the text parses to with
// the value, not the text with the value pretty-printed. And moving or removing an extension keeps a row's unparseable
// text in the rows after it, instead of dropping it to the last valid value; so does adding an extension.
// The first cases render JsonField under a FieldCommitContext whose `register` is recorded: the editor's contract with a
// field that holds an uncommitted draft. The others open #6's step template editor through the app over
// test/fixtures/acceptance/workspace-npqs (see SOURCES.md there): officer_review.json has extensions authz and
// payload_schema.
import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { JsonField } from '@/templates/JsonField'
import { FieldCommitContext, type FieldCommitApi } from '@/ui/fieldCommitContext'
import { openReviewTaskSpied, openStepEditor, saveButton } from '@/test/acceptance/templateApp'

const STEP = 'npqs-visual-sample-draw--officer-review'
const BROKEN = '{"form": '

function renderField(value: unknown) {
  const register = vi.fn<FieldCommitApi['register']>()
  const onChange = vi.fn()
  render(
    <Theme>
      <FieldCommitContext.Provider value={{ register }}>
        <JsonField label="Other" pointer="/other" value={value as never} onChange={onChange} onError={vi.fn()} />
      </FieldCommitContext.Provider>
    </Theme>,
  )
  return { register, onChange, box: screen.getByRole('textbox', { name: 'Other' }) }
}

/** Whether the field's latest registration hands the editor a commit (an uncommitted draft) rather than clearing it. */
const registered = (register: ReturnType<typeof renderField>['register']): boolean =>
  register.mock.calls.length > 0 && typeof register.mock.calls.at(-1)![0] === 'function'

describe('Carried: JsonField compares parsed text with the value', () => {
  it('Carried: text that parses to the value, formatted differently, is not uncommitted after it loses focus', async () => {
    const user = userEvent.setup()
    const { register, onChange, box } = renderField({ a: 1, b: [2, 3] })
    await user.clear(box)
    box.focus()
    await user.paste('{"a":1,"b":[2,3]}')
    await user.tab()
    expect(onChange).not.toHaveBeenCalled()
    expect(registered(register)).toBe(false)
  })

  it('Carried: text that parses to the value while it is typed registers no commit', async () => {
    const user = userEvent.setup()
    const { register, box } = renderField({ a: 1 })
    await user.clear(box)
    box.focus()
    await user.paste('{ "a" : 1 }')
    expect(registered(register)).toBe(false)
  })

  it('Carried: text that parses to another value is uncommitted until it loses focus', async () => {
    const user = userEvent.setup()
    const { register, box } = renderField({ a: 1 })
    await user.clear(box)
    box.focus()
    await user.paste('{"a":2}')
    expect(registered(register)).toBe(true)
  })
})

async function stepEditor() {
  const app = await openReviewTaskSpied()
  const form = await openStepEditor(app.user, app.canvas, 'TASK userform', STEP)
  return { ...app, form }
}

const extension = (form: HTMLElement, n: number): HTMLElement =>
  within(form).getByRole('group', { name: `Extension ${n}` })
const properties = (group: HTMLElement): HTMLTextAreaElement =>
  within(group).getByRole<HTMLTextAreaElement>('textbox', { name: 'properties' })

async function breakSecond(user: ReturnType<typeof userEvent.setup>, form: HTMLElement): Promise<void> {
  const box = properties(extension(form, 2))
  await user.clear(box)
  box.focus()
  await user.paste(BROKEN)
  await user.tab()
  expect(box).toHaveAttribute('aria-invalid', 'true')
}

describe('Carried: moving or removing an extension keeps unparseable text in the rows after it', () => {
  it('Carried: moving extension 1 down keeps extension 2’s unparseable properties with it, now in row 1', async () => {
    const { user, form, calls } = await stepEditor()
    await breakSecond(user, form)
    await user.click(within(extension(form, 1)).getByRole('button', { name: 'Move extension 1 down' }))
    const first = extension(form, 1)
    expect(within(first).getByLabelText('id', { exact: true })).toHaveValue('payload_schema')
    expect(properties(first)).toHaveValue(BROKEN)
    expect(properties(first)).toHaveAttribute('aria-invalid', 'true')
    expect(properties(extension(form, 2)).value).toContain('PENDING_USER')
    expect(calls).toHaveLength(0)
  }, 20_000)

  it('Carried: removing extension 1 keeps extension 2’s unparseable properties, now in row 1', async () => {
    const { user, form, calls } = await stepEditor()
    await breakSecond(user, form)
    await user.click(within(extension(form, 1)).getByRole('button', { name: 'Remove extension 1' }))
    const first = extension(form, 1)
    expect(within(first).getByLabelText('id', { exact: true })).toHaveValue('payload_schema')
    expect(properties(first)).toHaveValue(BROKEN)
    expect(properties(first)).toHaveAttribute('aria-invalid', 'true')
    expect(within(form).queryByRole('group', { name: 'Extension 2' })).toBeNull()
    expect(calls).toHaveLength(0)
  }, 20_000)
})

describe('Carried: adding an extension keeps unparsed text in another extension', () => {
  it('Carried: Add extension keeps extension 2’s unparsed properties in row 2, adds row 3, and Save stays refused', async () => {
    const { user, form, calls } = await stepEditor()
    await breakSecond(user, form)
    await user.click(within(form).getByRole('button', { name: 'Add extension' }))
    const second = extension(form, 2)
    expect(within(second).getByLabelText('id', { exact: true })).toHaveValue('payload_schema')
    expect(properties(second)).toHaveValue(BROKEN)
    expect(properties(second)).toHaveAttribute('aria-invalid', 'true')
    expect(properties(extension(form, 1)).value).toContain('PENDING_USER')
    expect(extension(form, 3)).toBeInTheDocument()
    await user.click(saveButton())
    expect(calls).toHaveLength(0)
  }, 20_000)
})
