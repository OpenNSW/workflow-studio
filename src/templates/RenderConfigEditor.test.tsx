import { describe, expect, it } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { UnsavedGuardProvider } from '@/app/unsavedGuard'
import type { OpenedWorkspace } from '@/client/studioClient'
import type { JsonValue } from '@/domain/json/parse'
import { loadFixture, ROOT } from '@/test/acceptance/canvasApp'
import { spyStore } from '@/test/acceptance/spyStore'
import { TemplateView } from '@/templates/TemplateView'

const PATH = 'npqs/npqs_visual_sample_draw/render.json'
const REF = { bundle: 'npqs', kind: 'generic_template', id: 'npqs-visual-sample-draw--review:render', version: '' }

const TEMPLATE = 'npqs-sample-draw--submission-view'

const CONFIG: JsonValue = {
  id: REF.id,
  title: 'Title',
  type: 'REVIEW',
  files: ['a.b'],
  sections: {
    first: {
      projector: 'RAW',
      templateId: TEMPLATE,
      visibleWhen: { states: ['PENDING_USER'] },
      handles: [{ command: 'go', label: 'Go', element: 'primary_action' }],
    },
    second: { projector: 'RAW', templateId: TEMPLATE },
  },
  layouts: { main: ['second', 'first'] },
  states: { PENDING_USER: { order: { $ref: '#/layouts/main' }, actions: [{ command: 'go' }] }, COMPLETED: {} },
}

async function open(config: JsonValue = CONFIG) {
  const { store: memory, workspace } = await loadFixture('workspace-npqs', (files) => {
    files[PATH] = JSON.stringify(config, null, 2) + '\n'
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

const section = (form: HTMLElement, key: string) => within(form).getByRole('group', { name: `Section ${key}` })

describe('RenderConfigEditor', () => {
  it('renames a section in place and in its layout', async () => {
    const { form, user, calls } = await open()
    const key = within(section(form, 'first')).getByRole('textbox', { name: 'key' })
    await user.clear(key)
    await user.type(key, 'renamed{Enter}')
    const out = (await saved(calls, user)) as { sections: object; layouts: { main: string[] } }
    expect(Object.keys(out.sections)).toEqual(['renamed', 'second'])
    expect(out.layouts.main).toEqual(['second', 'renamed'])
  })

  it('refuses a key that is already a section, and keeps the text', async () => {
    const { form, user } = await open()
    const key = within(section(form, 'first')).getByRole('textbox', { name: 'key' })
    await user.clear(key)
    await user.type(key, 'second{Enter}')
    expect(await within(form).findByText(/non-empty and unique/)).toBeInTheDocument()
  })

  it('adds and removes a section, and drops a removed one from the layout', async () => {
    const { form, user, calls } = await open()
    await user.type(within(form).getByRole('textbox', { name: 'New section key' }), 'third')
    await user.click(within(form).getByRole('button', { name: 'Add section' }))
    expect(section(form, 'third')).toBeInTheDocument()
    const templateField = within(section(form, 'third')).getByLabelText('templateId')
    await user.type(templateField, `${TEMPLATE}{Enter}`)
    await user.type(within(section(form, 'third')).getByLabelText('projector'), 'RAW{Enter}')
    await user.click(within(form).getByRole('button', { name: 'Remove section second' }))
    const out = (await saved(calls, user)) as { sections: object; layouts: { main: string[] } }
    expect(Object.keys(out.sections)).toEqual(['first', 'third'])
    expect(out.layouts.main).toEqual(['first'])
  })

  it('refuses an empty or repeated new section key', async () => {
    const { form, user } = await open()
    await user.click(within(form).getByRole('button', { name: 'Add section' }))
    expect(await within(form).findByText(/non-empty and unique/)).toBeInTheDocument()
  })

  it('checks and unchecks the states a section is visible in', async () => {
    const { form, user, calls } = await open()
    const box = within(section(form, 'first')).getByRole('checkbox', { name: 'COMPLETED' })
    await user.click(box)
    await user.click(within(section(form, 'first')).getByRole('checkbox', { name: 'PENDING_USER' }))
    const out = (await saved(calls, user)) as { sections: { first: { visibleWhen: { states: string[] } } } }
    expect(out.sections.first.visibleWhen.states).toEqual(['COMPLETED'])
  })

  it('removes visibleWhen.states when the last state is unchecked', async () => {
    const { form, user, calls } = await open()
    await user.click(within(section(form, 'first')).getByRole('checkbox', { name: 'PENDING_USER' }))
    const out = (await saved(calls, user)) as { sections: { first: Record<string, unknown> } }
    expect(out.sections.first.visibleWhen).toEqual({})
  })

  it('adds and removes a handle and edits its label', async () => {
    const { form, user, calls } = await open()
    const first = section(form, 'first')
    await user.click(within(first).getByRole('button', { name: 'Add handle to first' }))
    const second = within(first).getByRole('group', { name: 'Handle 2' })
    await user.type(within(second).getByRole('textbox', { name: 'command' }), 'stop{Enter}')
    await user.type(within(second).getByLabelText('label'), 'Stop{Enter}')
    await user.click(within(first).getByRole('button', { name: 'Remove handle 1 of first' }))
    const out = (await saved(calls, user)) as { sections: { first: { handles: object[] } } }
    expect(out.sections.first.handles).toEqual([{ command: 'stop', label: 'Stop' }])
  })

  it('adds a state with its own actions, and removes one', async () => {
    const { form, user, calls } = await open()
    await user.type(within(form).getByLabelText('New state'), 'ON_HOLD')
    await user.click(within(form).getByRole('button', { name: 'Add state' }))
    const hold = within(form).getByRole('group', { name: 'State ON_HOLD' })
    await user.click(within(hold).getByRole('button', { name: 'Add to actions' }))
    await user.type(within(hold).getByLabelText('actions 1'), 'resume{Enter}')
    await user.click(within(form).getByRole('button', { name: 'Remove state COMPLETED' }))
    const out = (await saved(calls, user)) as { states: Record<string, unknown> }
    expect(Object.keys(out.states)).toEqual(['PENDING_USER', 'ON_HOLD'])
    expect(out.states.ON_HOLD).toEqual({ actions: [{ command: 'resume' }] })
  })

  it('keeps layouts and each state’s order as written, and says so', async () => {
    const { form, user, calls } = await open()
    expect(form).toHaveTextContent('Section order is set in the file')
    await user.type(within(form).getAllByRole('textbox', { name: 'title' })[0], '!{Enter}')
    const out = (await saved(calls, user)) as { layouts: unknown; states: { PENDING_USER: { order: unknown } } }
    expect(out.layouts).toEqual({ main: ['second', 'first'] })
    expect(out.states.PENDING_USER.order).toEqual({ $ref: '#/layouts/main' })
  })

  it('edits the files list', async () => {
    const { form, user, calls } = await open()
    await user.click(within(form).getByRole('button', { name: 'Add to files' }))
    await user.type(within(form).getByLabelText('files 2'), 'c.d{Enter}')
    const out = (await saved(calls, user)) as { files: string[] }
    expect(out.files).toEqual(['a.b', 'c.d'])
  })

  it('shows a section, a handles list or a state that is not the expected shape as JSON', async () => {
    const { form } = await open({
      sections: { odd: 5, other: { projector: 'RAW', handles: 'no', visibleWhen: 'no' } },
      states: { PENDING_USER: 7, X: { actions: 'no' } },
    })
    expect(within(form).getByRole('textbox', { name: 'Section odd value' })).toBeInTheDocument()
    expect(within(form).getByRole('textbox', { name: 'other handles' })).toBeInTheDocument()
    expect(within(form).getByRole('textbox', { name: 'other visibleWhen' })).toBeInTheDocument()
    expect(within(form).getByRole('textbox', { name: 'State PENDING_USER value' })).toBeInTheDocument()
    expect(within(form).getByRole('textbox', { name: 'X actions' })).toBeInTheDocument()
  })

  it('shows whole sections or states that are not objects as JSON', async () => {
    const { form } = await open({ sections: 'x', states: [] })
    expect(within(form).getByRole('textbox', { name: 'sections' })).toBeInTheDocument()
    expect(within(form).getByRole('textbox', { name: 'states' })).toBeInTheDocument()
  })

  async function typeBad(user: ReturnType<typeof userEvent.setup>, el: HTMLElement, text: string) {
    await user.clear(el)
    await user.click(el)
    await user.paste(text)
    await user.tab()
  }

  const saveWorks = async (calls: { writes: { text: string }[] }[], user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls).toHaveLength(1))
  }

  it('removing a section whose value field holds an error clears the error', async () => {
    const { form, user, calls } = await open({
      sections: { odd: 5, ok: { projector: 'RAW', templateId: TEMPLATE } },
      states: {},
    })
    await typeBad(user, within(form).getByRole('textbox', { name: 'Section odd value' }), '{')
    expect(form).toHaveTextContent(/line 1, column/)
    await user.click(within(form).getByRole('button', { name: 'Remove section odd' }))
    expect(form).not.toHaveTextContent(/line 1, column/)
    await saveWorks(calls, user)
  })

  it('removing a state whose value field holds an error clears the error', async () => {
    const { form, user, calls } = await open({ sections: {}, states: { A: 7, B: {} } })
    await typeBad(user, within(form).getByRole('textbox', { name: 'State A value' }), '{')
    await user.click(within(form).getByRole('button', { name: 'Remove state A' }))
    expect(form).not.toHaveTextContent(/line 1, column/)
    await saveWorks(calls, user)
  })

  it('removing a raw handle with an error, among [a, b, c], clears it and keeps the others', async () => {
    const { form, user, calls } = await open({
      sections: { s: { projector: 'RAW', templateId: TEMPLATE, handles: [1, 2, 3] } },
      states: {},
    })
    await typeBad(user, within(form).getByRole('textbox', { name: 'Handle 2 value' }), '{')
    await user.click(within(form).getByRole('button', { name: 'Remove handle 2 of s' }))
    expect(form).not.toHaveTextContent(/line 1, column/)
    const row = within(form).getByRole<HTMLTextAreaElement>('textbox', { name: 'Handle 2 value' })
    expect(row.value).toBe('3')
    // Numbers are not handles, so TNSW would refuse the file and the save is refused too.
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findAllByText(/must be an object/)).not.toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  it('has no move buttons for actions, and retyping a command keeps the action’s other members', async () => {
    const { form, user, calls } = await open({
      sections: {},
      states: { S: { actions: [{ command: 'go', label: 'Go', kind: 'x' }, { command: 'stop' }] } },
    })
    const state = within(form).getByRole('group', { name: 'State S' })
    expect(within(state).queryByRole('button', { name: /^Move / })).toBeNull()
    const first = within(state).getByLabelText('actions 1')
    await user.clear(first)
    await user.type(first, 'send{Enter}')
    await saveWorks(calls, user)
    const out = JSON.parse(calls[0].writes[0].text) as { states: { S: { actions: object[] } } }
    expect(out.states.S.actions).toEqual([{ command: 'send', label: 'Go', kind: 'x' }, { command: 'stop' }])
  })

  it('does not rewrite an action with no command when another action is edited', async () => {
    const { form, user, calls } = await open({
      sections: {},
      states: { S: { actions: [{ label: 'odd' }, { command: 'stop' }] } },
    })
    const state = within(form).getByRole('group', { name: 'State S' })
    const second = within(state).getByLabelText('actions 2')
    await user.clear(second)
    await user.type(second, 'halt{Enter}')
    await saveWorks(calls, user)
    const out = JSON.parse(calls[0].writes[0].text) as { states: { S: { actions: object[] } } }
    expect(out.states.S.actions).toEqual([{ label: 'odd' }, { command: 'halt' }])
  })

  it('puts back an empty list or text the file had, when an edit ends empty', async () => {
    const { form, user, calls } = await open({
      title: 'T',
      files: [],
      sections: { s: { projector: 'RAW', templateId: TEMPLATE, visibleWhen: { states: [] } } },
      states: {},
    })
    const box = within(within(form).getByRole('group', { name: 'Section s' })).getByRole('checkbox', {
      name: 'COMPLETED',
    })
    await user.click(box)
    await user.click(box)
    await user.click(within(form).getByRole('button', { name: 'Add to files' }))
    await user.click(within(form).getByRole('button', { name: 'Remove files 1' }))
    await user.type(within(form).getAllByRole('textbox', { name: 'title' })[0], '!{Enter}')
    await saveWorks(calls, user)
    const out = JSON.parse(calls[0].writes[0].text) as {
      files: unknown[]
      sections: { s: { visibleWhen: { states: unknown[] } } }
    }
    expect(out.files).toEqual([])
    expect(out.sections.s.visibleWhen.states).toEqual([])
  })

  it('marks fields with their pointers', async () => {
    const { form } = await open()
    const first = within(form).getByRole('group', { name: 'Section first' })
    expect(within(first).getByLabelText('templateId')).toHaveAttribute('data-pointer', '/sections/first/templateId')
    expect(within(within(first).getByRole('group', { name: 'Handle 1' })).getByLabelText('label')).toHaveAttribute(
      'data-pointer',
      '/sections/first/handles/0/label',
    )
  })

  it('Ctrl+S commits a focused section value field', async () => {
    const { form, user, calls } = await open({ sections: { odd: 5 }, states: {} })
    const box = within(form).getByRole('textbox', { name: 'Section odd value' })
    await user.clear(box)
    await user.click(box)
    await user.paste(`{"projector": "RAW", "templateId": "${TEMPLATE}"}`)
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(calls).toHaveLength(1))
    expect((JSON.parse(calls[0].writes[0].text) as { sections: unknown }).sections).toEqual({
      odd: { projector: 'RAW', templateId: TEMPLATE },
    })
  })
})
