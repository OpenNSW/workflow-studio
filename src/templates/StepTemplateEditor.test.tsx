import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { UnsavedGuardProvider } from '@/app/unsavedGuard'
import type { OpenedWorkspace } from '@/client/studioClient'
import { loadFixture, ROOT } from '@/test/acceptance/canvasApp'
import { addStep, descriptorText, minimalDescriptor } from '@/test/acceptance/pluginFixtures'
import { spyStore } from '@/test/acceptance/spyStore'
import { TemplateView } from '@/templates/TemplateView'

const DESCRIPTOR = minimalDescriptor('SYNTHETIC', {
  type: 'object',
  required: ['name'],
  properties: {
    name: { type: 'string', title: 'Display name' },
    note: { type: 'string' },
    mode: { type: 'string', enum: ['fast', 'slow'] },
    retries: { type: 'integer', default: 3 },
    flag: { type: 'boolean' },
    target: { type: 'string', 'x-ref': { kind: 'workflow' } },
    nested: { type: 'object' },
  },
})

const STEP = {
  id: 'npqs-synthetic',
  task_type: 'SYNTHETIC',
  output_namespace: 'ns',
  plugin_properties: { name: 'a', extra: { keep: true } },
  extensions: [
    { id: 'authz', phase: 'PRE_RESUME', properties: { roles: [] } },
    { id: 'second', phase: 'POST_RESUME' },
  ],
}

async function open(step: Record<string, unknown> = STEP, descriptor: boolean = true) {
  const { store: memory, workspace } = await loadFixture('workspace-npqs', (files) => {
    if (descriptor) files['plugins/SYNTHETIC.json'] = descriptorText(DESCRIPTOR)
    addStep(files, 'npqs', 'npqs_visual_sample_draw/synthetic.json', step)
  })
  const { store, calls } = spyStore(memory)
  const opened: OpenedWorkspace = { root: ROOT, selectedBundle: 'npqs', store, workspace }
  render(
    <Theme>
      <UnsavedGuardProvider>
        <TemplateView
          opened={opened}
          target={{ bundle: 'npqs', kind: 'subtask_template', id: String(step.id), version: '' }}
        />
      </UnsavedGuardProvider>
    </Theme>,
  )
  return { calls, user: userEvent.setup(), form: screen.getByRole('form') }
}

const props = (form: HTMLElement) => within(form).getByRole('group', { name: 'plugin_properties' })

async function savedValue(calls: { writes: { text: string }[] }[], user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  return JSON.parse(calls[0].writes[0].text) as Record<string, unknown>
}

describe('StepTemplateEditor and PluginPropertiesForm', () => {
  it('draws each declared field by its schema: a title, a choice, a number with its default, a switch, a picker, JSON', async () => {
    const { form } = await open()
    const group = props(form)
    expect(within(group).getByText('Display name')).toBeInTheDocument()
    expect(within(group).getByRole('combobox', { name: 'mode' })).toBeInTheDocument()
    expect(group).toHaveTextContent('default: 3')
    expect(within(group).getByRole('switch', { name: 'flag' })).toBeInTheDocument()
    const target = within(group).getByLabelText('target')
    expect(target.getAttribute('list')).toBeTruthy()
    expect(within(group).getByRole('textbox', { name: 'nested' })).toBeInTheDocument()
    expect(within(group).getByRole('textbox', { name: 'name' })).toHaveAttribute('aria-required', 'true')
  })

  it('writes a text, a choice and a switch in place, and keeps the members it does not declare', async () => {
    const { form, user, calls } = await open()
    const group = props(form)
    const name = within(group).getByRole('textbox', { name: 'name' })
    await user.clear(name)
    await user.type(name, 'b{Enter}')
    await user.selectOptions(within(group).getByRole('combobox', { name: 'mode' }), 'slow')
    await user.click(within(group).getByRole('switch', { name: 'flag' }))
    const saved = (await savedValue(calls, user)) as { plugin_properties: Record<string, unknown> }
    expect(saved.plugin_properties).toEqual({ name: 'b', extra: { keep: true }, mode: 'slow', flag: true })
    expect(Object.keys(saved.plugin_properties).slice(0, 2)).toEqual(['name', 'extra'])
  })

  it('writes a whole number, and refuses text that is not one', async () => {
    const { form, user, calls } = await open()
    const retries = within(props(form)).getByRole('textbox', { name: 'retries' })
    await user.type(retries, '2.5{Enter}')
    expect(await within(props(form)).findByText('retries must be a whole number')).toBeInTheDocument()
    await user.clear(retries)
    await user.type(retries, '4{Enter}')
    const saved = (await savedValue(calls, user)) as { plugin_properties: Record<string, unknown> }
    expect(saved.plugin_properties.retries).toBe(4)
  })

  it('removes a member when its text is cleared', async () => {
    const { form, user, calls } = await open({
      ...STEP,
      plugin_properties: { name: 'a', note: 'x', extra: { keep: true } },
    })
    const note = within(props(form)).getByRole('textbox', { name: 'note' })
    await user.clear(note)
    await user.keyboard('{Enter}')
    const saved = (await savedValue(calls, user)) as { plugin_properties: Record<string, unknown> }
    expect(saved.plugin_properties).toEqual({ name: 'a', extra: { keep: true } })
  })

  it('edits members the descriptor does not declare as JSON', async () => {
    const { form, user, calls } = await open()
    const other = within(props(form)).getByRole('textbox', { name: 'Other plugin_properties members' })
    await user.clear(other)
    other.focus()
    await user.paste('{"extra": {"keep": false}, "added": 1}')
    await user.tab()
    const saved = (await savedValue(calls, user)) as { plugin_properties: Record<string, unknown> }
    expect(saved.plugin_properties).toEqual({ name: 'a', extra: { keep: false }, added: 1 })
  })

  it('edits extensions: id, phase, order and removal; and adds one', async () => {
    const { form, user, calls } = await open()
    const first = within(form).getByRole('group', { name: 'Extension 1' })
    const id = within(first).getByRole('textbox', { name: 'id' })
    await user.clear(id)
    await user.type(id, 'renamed{Enter}')
    await user.click(within(form).getByRole('button', { name: 'Move extension 1 down' }))
    await user.click(within(form).getByRole('button', { name: 'Add extension' }))
    const saved = (await savedValue(calls, user)) as { extensions: { id: string }[] }
    expect(saved.extensions.map((e) => e.id)).toEqual(['second', 'renamed', ''])
  })

  it('removes an extension', async () => {
    const { form, user, calls } = await open()
    await user.click(within(form).getByRole('button', { name: 'Remove extension 2' }))
    const saved = (await savedValue(calls, user)) as { extensions: { id: string }[] }
    expect(saved.extensions.map((e) => e.id)).toEqual(['authz'])
  })

  it('shows a task type without a descriptor as one JSON field with the opaque-plugin note', async () => {
    const { form, user, calls } = await open({ ...STEP, task_type: 'UNKNOWN_PLUGIN' }, false)
    expect(form).toHaveTextContent(/opaque plugin/)
    const json = within(form).getByRole('textbox', { name: 'plugin_properties' })
    await user.clear(json)
    json.focus()
    await user.paste('{"z": 1}')
    await user.tab()
    const saved = (await savedValue(calls, user)) as { plugin_properties: unknown }
    expect(saved.plugin_properties).toEqual({ z: 1 })
  })

  it('changing task_type writes only task_type', async () => {
    const { form, user, calls } = await open()
    const type = within(form).getByLabelText('task_type')
    await user.clear(type)
    await user.type(type, 'USER_INPUT{Enter}')
    const saved = await savedValue(calls, user)
    expect(saved).toEqual({ ...STEP, task_type: 'USER_INPUT' })
  })

  it('sets draft.command, which then needs an output namespace', async () => {
    const { form, user } = await open({ ...STEP, output_namespace: undefined })
    const command = within(form).getByRole('textbox', { name: 'draft.command' })
    await user.type(command, 'save_as_draft{Enter}')
    expect(form).toHaveTextContent('/output_namespace')
  })

  async function typeBad(user: ReturnType<typeof userEvent.setup>, el: HTMLElement, text: string) {
    await user.clear(el)
    await user.click(el)
    await user.paste(text)
    await user.tab()
  }

  const three = {
    ...STEP,
    extensions: [
      { id: 'a', phase: 'PRE_RESUME', properties: { z: 1 } },
      { id: 'b', phase: 'PRE_RESUME', properties: { z: 2 } },
      { id: 'c', phase: 'PRE_RESUME', properties: { z: 3 } },
    ],
  }

  it('removing an extension whose properties field holds an error clears the error, and Save works', async () => {
    const { form, user, calls } = await open()
    const second = within(form).getByRole('group', { name: 'Extension 2' })
    await typeBad(user, within(second).getByRole('textbox', { name: 'properties' }), '{')
    expect(form).toHaveTextContent(/line 1, column/)
    await user.click(within(form).getByRole('button', { name: 'Remove extension 2' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    const saved = JSON.parse(calls[0].writes[0].text) as { extensions: { id: string }[] }
    expect(saved.extensions.map((e) => e.id)).toEqual(['authz'])
  })

  it('adding an extension keeps a bad properties text in the rows that were there, and Save stays refused', async () => {
    const { form, user, calls } = await open(three)
    const b = within(form).getByRole('group', { name: 'Extension 2' })
    await typeBad(user, within(b).getByRole('textbox', { name: 'properties' }), '{"bad":')
    await user.click(within(form).getByRole('button', { name: 'Add extension' }))
    const kept = within(form).getByRole('group', { name: 'Extension 2' })
    expect(within(kept).getByRole<HTMLTextAreaElement>('textbox', { name: 'properties' }).value).toBe('{"bad":')
    expect(within(kept).getByText(/line 1, column/)).toBeInTheDocument()
    expect(within(form).getByRole('group', { name: 'Extension 4' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(calls).toHaveLength(0)
  })

  it('removing b of [a, b, c] while b has a bad properties text leaves c’s properties as they were', async () => {
    const { form, user, calls } = await open(three)
    const b = within(form).getByRole('group', { name: 'Extension 2' })
    await typeBad(user, within(b).getByRole('textbox', { name: 'properties' }), '{"bad":')
    await user.click(within(form).getByRole('button', { name: 'Remove extension 2' }))
    const c = within(form).getByRole('group', { name: 'Extension 2' })
    expect(within(c).getByRole<HTMLTextAreaElement>('textbox', { name: 'properties' }).value).toContain('"z": 3')
    // Typing and committing in the row that now shows c writes c's own properties.
    await typeBad(user, within(c).getByRole('textbox', { name: 'properties' }), '{"z": 4}')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    const saved = JSON.parse(calls[0].writes[0].text) as { extensions: { id: string; properties: unknown }[] }
    expect(saved.extensions).toEqual([
      { id: 'a', phase: 'PRE_RESUME', properties: { z: 1 } },
      { id: 'c', phase: 'PRE_RESUME', properties: { z: 4 } },
    ])
  })

  it('moving an extension whose row holds an error takes the error with it and leaves none in the row it passed', async () => {
    const { form, user, calls } = await open(three)
    const b = within(form).getByRole('group', { name: 'Extension 2' })
    await typeBad(user, within(b).getByRole('textbox', { name: 'properties' }), '{')
    await user.click(within(form).getByRole('button', { name: 'Move extension 2 down' }))
    const [second, third] = ['Extension 2', 'Extension 3'].map((name) => within(form).getByRole('group', { name }))
    expect(within(second).queryByText(/line 1, column/)).toBeNull()
    expect(within(third).getByText(/line 1, column/)).toBeInTheDocument()
    expect(within(third).getByLabelText('id', { exact: true })).toHaveValue('b')
    // The text that doesn't parse still blocks a save.
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(calls).toHaveLength(0)
  })

  it('changing task_type from an opaque plugin to a described one clears the opaque field’s pending error', async () => {
    const { form, user, calls } = await open({ ...STEP, task_type: 'UNKNOWN_PLUGIN' }, true)
    await typeBad(user, within(form).getByRole('textbox', { name: 'plugin_properties' }), '{')
    expect(form).toHaveTextContent(/line 1, column/)
    const type = within(form).getByLabelText('task_type')
    await user.clear(type)
    await user.type(type, 'SYNTHETIC{Enter}')
    expect(form).not.toHaveTextContent(/line 1, column/)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls).toHaveLength(1))
  })

  it('Ctrl+S commits the focused extension properties field', async () => {
    const { form, user, calls } = await open()
    const first = within(form).getByRole('group', { name: 'Extension 1' })
    const box = within(first).getByRole('textbox', { name: 'properties' })
    await user.clear(box)
    await user.click(box)
    await user.paste('{"x": 1}')
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(calls).toHaveLength(1))
    const saved = JSON.parse(calls[0].writes[0].text) as { extensions: { properties: unknown }[] }
    expect(saved.extensions[0].properties).toEqual({ x: 1 })
  })

  it('marks fields with their pointers', async () => {
    const { form } = await open()
    expect(within(form).getByLabelText('output_namespace')).toHaveAttribute('data-pointer', '/output_namespace')
    expect(within(form).getByRole('textbox', { name: 'name' })).toHaveAttribute(
      'data-pointer',
      '/plugin_properties/name',
    )
    expect(within(within(form).getByRole('group', { name: 'Extension 2' })).getByLabelText('id')).toHaveAttribute(
      'data-pointer',
      '/extensions/1/id',
    )
  })
})
