import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { UnsavedGuardProvider } from '@/app/unsavedGuard'
import type { OpenedWorkspace } from '@/client/studioClient'
import { loadFixture, ROOT } from '@/test/acceptance/canvasApp'
import { spyStore } from '@/test/acceptance/spyStore'
import { TemplateView } from '@/templates/TemplateView'

const PATH = 'npqs/npqs_visual_sample_draw/task_template.json'
const REF = { bundle: 'npqs', kind: 'task_template', id: 'npqs-visual-sample-draw--review', version: '' }

async function open(edit?: (value: Record<string, unknown>) => void) {
  const { store: memory, workspace } = await loadFixture('workspace-npqs', (files) => {
    const value = JSON.parse(files[PATH]) as Record<string, unknown>
    edit?.(value)
    files[PATH] = JSON.stringify(value, null, 2) + '\n'
  })
  const { store, calls } = spyStore(memory)
  const opened: OpenedWorkspace = { root: ROOT, selectedBundle: 'npqs', store, workspace }
  render(
    <Theme>
      <UnsavedGuardProvider>
        <TemplateView opened={opened} target={REF} />
      </UnsavedGuardProvider>
    </Theme>,
  )
  return { calls, user: userEvent.setup(), form: screen.getByRole('form') }
}

async function saved(calls: { writes: { text: string }[] }[], user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  return JSON.parse(calls[0].writes[0].text) as Record<string, unknown>
}

describe('TaskTemplateEditor', () => {
  it('shows the id as text, not a field', async () => {
    const { form } = await open()
    expect(form).toHaveTextContent(REF.id)
    expect(within(form).queryByRole('textbox', { name: 'id' })).toBeNull()
  })

  it('writes type, workflow_id and render_config_id, and removes a member when its text is cleared', async () => {
    const { form, user, calls } = await open()
    const type = within(form).getByRole('textbox', { name: 'type' })
    await user.clear(type)
    await user.type(type, 'REVIEW{Enter}')
    const workflow = within(form).getByLabelText('workflow_id')
    await user.clear(workflow)
    await user.type(workflow, 'other-workflow{Enter}')
    const renderConfig = within(form).getByLabelText('render_config_id')
    await user.clear(renderConfig)
    await user.keyboard('{Enter}')
    const out = await saved(calls, user)
    expect(out.type).toBe('REVIEW')
    expect(out.workflow_id).toBe('other-workflow')
    expect(out).not.toHaveProperty('render_config_id')
  })

  it('leaves an absent claimable absent until it is turned on, and removes it again when turned off', async () => {
    const { form, user, calls } = await open((value) => delete value.claimable)
    const claimable = within(form).getByRole('switch', { name: 'claimable' })
    expect(claimable).toHaveAttribute('aria-checked', 'false')
    expect(form).toHaveTextContent('stays unset until you turn it on')
    await user.click(claimable)
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes')
    await user.click(claimable)
    expect(screen.getByRole('status')).toHaveTextContent('No changes')
    await user.click(claimable)
    const out = await saved(calls, user)
    expect(out.claimable).toBe(true)
  })

  it('writes false for a claimable that the file has', async () => {
    const { form, user, calls } = await open()
    await user.click(within(form).getByRole('switch', { name: 'claimable' }))
    expect((await saved(calls, user)).claimable).toBe(false)
  })

  it('creates read.roles when the file has none', async () => {
    const { form, user, calls } = await open((value) => delete value.read)
    await user.click(within(form).getByRole('button', { name: 'Add to read.roles' }))
    await user.type(within(form).getByLabelText('read.roles 1'), 'officer{Enter}')
    expect((await saved(calls, user)).read).toEqual({ roles: ['officer'] })
  })

  it('edits members it does not model as JSON, and keeps the modelled ones', async () => {
    const { form, user, calls } = await open((value) => (value.x_future = { a: 1 }))
    const other = within(form).getByRole('textbox', { name: 'Other members' })
    expect((other as HTMLTextAreaElement).value).toContain('x_future')
    await user.clear(other)
    other.focus()
    await user.paste('{"x_future": {"a": 2}, "x_new": true}')
    await user.tab()
    const out = await saved(calls, user)
    expect(out.x_future).toEqual({ a: 2 })
    expect(out.x_new).toBe(true)
    expect(out.id).toBe(REF.id)
  })

  it('refuses a save while a JSON field holds text that does not parse', async () => {
    const { form, user, calls } = await open()
    const other = within(form).getByRole('textbox', { name: 'Other members' })
    await user.clear(other)
    other.focus()
    await user.paste('{')
    await user.tab()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('/other: line 1')
    expect(calls).toHaveLength(0)
  })
})
