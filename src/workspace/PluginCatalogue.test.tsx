import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { PluginCatalogue } from '@/workspace/PluginCatalogue'

const CUSTOM = JSON.stringify({
  schema: 'workflow-studio/plugin@1.0',
  taskType: 'CUSTOM_CALL',
  title: 'Custom call',
  description: 'Does a thing.',
  source: 'host/custom.go',
  mode: 'suspends',
  states: ['WAITING'],
  outputNamespace: 'required',
  extra: true,
  properties: {
    type: 'object',
    required: ['name'],
    properties: {
      name: { type: 'string', minLength: 1, 'x-prefill': 'hello' },
      token: { type: 'string', 'x-requiredWhen': { input: 'reply', mapped: true } },
      items: { type: 'array', items: { type: 'string' } },
    },
  },
  inputs: [{ name: 'reply', description: 'Reply token', required: true }],
  outputs: [{ name: '', description: 'The result' }],
})

async function workspace(files: Record<string, string> = {}) {
  return openWorkspace(
    createMemoryStore({
      'b/manifest.json': JSON.stringify({
        artifacts: [{ id: 's', kind: 'subtask_template', version: '', path: 's.json' }],
      }),
      'b/s.json': JSON.stringify({ id: 's', task_type: 'MYSTERY' }),
      ...files,
    }),
  )
}

describe('PluginCatalogue', () => {
  it('lists every plugin with origin, usage and the task types without a descriptor', async () => {
    render(<PluginCatalogue workspace={await workspace({ 'plugins/CUSTOM_CALL.json': CUSTOM })} onReload={vi.fn()} />)
    const list = screen.getByRole('list', { name: 'Plugins' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(11)
    const custom = within(list).getByText('CUSTOM_CALL').closest('li') as HTMLElement
    expect(custom).toHaveTextContent('workspace')
    expect(custom).toHaveTextContent('plugins/CUSTOM_CALL.json')
    expect(custom).toHaveTextContent('0 step templates')
    expect(custom).toHaveTextContent('1 warning')
    const undescribed = screen.getByRole('list', { name: 'Task types without a descriptor' })
    expect(undescribed).toHaveTextContent('MYSTERY: s')
  })

  it('shows load problems with their line', async () => {
    render(<PluginCatalogue workspace={await workspace({ 'plugins/BAD.json': '{\n nope' })} onReload={vi.fn()} />)
    const problems = screen.getByRole('list', { name: 'Load problems' })
    expect(problems).toHaveTextContent('plugins/BAD.json')
    expect(problems).toHaveTextContent('(line 2)')
  })

  it('shows neither problems nor undescribed lists when there are none', async () => {
    render(<PluginCatalogue workspace={await openWorkspace(createMemoryStore({}))} onReload={vi.fn()} />)
    expect(screen.queryByRole('list', { name: 'Load problems' })).toBeNull()
    expect(screen.queryByRole('list', { name: 'Task types without a descriptor' })).toBeNull()
  })

  it('shows the details of the selected plugin and hides them on a second press', async () => {
    const user = userEvent.setup()
    render(<PluginCatalogue workspace={await workspace({ 'plugins/CUSTOM_CALL.json': CUSTOM })} onReload={vi.fn()} />)
    const select = screen.getByRole('button', { name: 'Custom call' })
    expect(select).toHaveAttribute('aria-pressed', 'false')
    await user.click(select)
    expect(select).toHaveAttribute('aria-pressed', 'true')
    const details = screen.getByRole('region', { name: 'Custom call details' })
    expect(details).toHaveTextContent('suspends')
    expect(details).toHaveTextContent('WAITING')
    expect(details).toHaveTextContent('park the step')
    const rows = within(details).getAllByRole('row')
    const row = (name: string) => rows.find((r) => r.querySelector('th, td')?.textContent === name) as HTMLElement
    expect(row('name')).toHaveTextContent('required')
    expect(row('name')).toHaveTextContent('"hello"')
    expect(row('name')).toHaveTextContent('min length 1')
    expect(row('token')).toHaveTextContent('required when reply is mapped')
    expect(row('[]')).toBeDefined()
    expect(within(details).getByRole('list', { name: 'Inputs' })).toHaveTextContent('reply (required): Reply token')
    expect(within(details).getByRole('list', { name: 'Outputs' })).toHaveTextContent('(the whole value): The result')
    expect(within(details).getByRole('list', { name: 'Warnings' })).toHaveTextContent('/extra')
    await user.click(select)
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('says so when a plugin has no fields, inputs or outputs', async () => {
    const user = userEvent.setup()
    render(<PluginCatalogue workspace={await workspace()} onReload={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'API call' }))
    const details = screen.getByRole('region', { name: 'API call details' })
    expect(within(details).getByText('None reserved.')).toBeInTheDocument()
    expect(within(details).getByText('Nothing written.')).toBeInTheDocument()
  })

  it('reloads on the button and shows a failure without losing the list', async () => {
    const user = userEvent.setup()
    const onReload = vi.fn(() => Promise.reject(new Error('server down')))
    render(<PluginCatalogue workspace={await workspace()} onReload={onReload} />)
    await user.click(screen.getByRole('button', { name: 'Reload descriptors' }))
    expect(onReload).toHaveBeenCalledOnce()
    expect(await screen.findByRole('alert')).toHaveTextContent('server down')
    expect(screen.getByRole('list', { name: 'Plugins' })).toBeInTheDocument()
  })
})
