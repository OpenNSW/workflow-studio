import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { TaskView } from '@/task/TaskView'
import { taskWorkspace } from '@/test/taskWorkspace'

async function setup(
  edit?: (files: Record<string, string>) => void,
  props: Partial<{ templateId: string; kinds: string[] }> = {},
) {
  const { workspace, store } = await taskWorkspace(edit)
  render(
    <Theme>
      <TaskView
        workspace={workspace}
        store={store}
        bundle="b"
        templateId="tt"
        kinds={['task_template']}
        selection={null}
        onSelectionChange={vi.fn()}
        onOpen={vi.fn()}
        {...props}
      />
    </Theme>,
  )
}

const canvas = () => screen.queryByRole('region', { name: 'Workflow canvas' })

describe('TaskView', () => {
  it('shows the task panel, the render config and the task-level canvas', async () => {
    await setup()
    const panel = screen.getByRole('complementary', { name: 'Task' })
    expect(within(panel).getByRole('region', { name: 'Task template' })).toBeInTheDocument()
    expect(within(panel).getByRole('region', { name: 'Render config' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
  })

  it('says a template that isn’t in the workspace is not found, with no panel or canvas', async () => {
    await setup(undefined, { templateId: 'gone', kinds: ['task_template', 'subtask_template'] })
    expect(screen.getByRole('alert')).toHaveTextContent('not found: task template or step template gone in bundle b')
    expect(screen.queryByRole('complementary', { name: 'Task' })).not.toBeInTheDocument()
    expect(canvas()).not.toBeInTheDocument()
  })

  it('shows the load error of a template that failed to load', async () => {
    await setup((files) => {
      files['b/tt.json'] = '{\n'
    })
    expect(screen.getByRole('alert')).toHaveTextContent('b/tt.json')
    expect(screen.queryByRole('complementary', { name: 'Task' })).not.toBeInTheDocument()
  })

  it('shows a render config that failed to load instead of its summary', async () => {
    await setup((files) => {
      files['b/render.json'] = '{\n'
    })
    const panel = screen.getByRole('complementary', { name: 'Task' })
    expect(panel).toHaveTextContent('b/render.json')
    expect(within(panel).queryByRole('region', { name: 'Render config' })).not.toBeInTheDocument()
  })

  it('shows no summary for a render config that isn’t there', async () => {
    await setup((files) => {
      files['b/tt.json'] = JSON.stringify({ id: 'tt', workflow_id: 'task-wf', render_config_id: 'nope' })
    })
    const panel = screen.getByRole('complementary', { name: 'Task' })
    expect(within(panel).queryByRole('region', { name: 'Render config' })).not.toBeInTheDocument()
    expect(within(panel).getByText('not found: template nope in bundle b')).toBeInTheDocument()
  })

  it('shows a callout instead of the canvas when the workflow is missing', async () => {
    await setup((files) => {
      files['b/tt.json'] = JSON.stringify({ id: 'tt', workflow_id: 'nope' })
    })
    await waitFor(() => expect(screen.getAllByText('not found: workflow nope in bundle b').length).toBeGreaterThan(0))
    expect(canvas()).not.toBeInTheDocument()
  })

  it('says when the template names no workflow', async () => {
    await setup((files) => {
      files['b/tt.json'] = JSON.stringify({ id: 'tt' })
    })
    expect(screen.getByText('tt names no workflow_id')).toBeInTheDocument()
  })

  it('shows the load error of a workflow that failed to load, with no canvas', async () => {
    await setup((files) => {
      files['b/task_wf.json'] = '{\n'
    })
    expect(await screen.findByRole('alert')).toHaveTextContent('b/task_wf.json')
    expect(canvas()).not.toBeInTheDocument()
  })

  it('keeps the same task panel element when the workflow’s layout finishes loading', async () => {
    await setup()
    const panel = screen.getByRole('complementary', { name: 'Task' })
    expect(screen.getByText('Loading layout…')).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Workflow canvas' })).toBeInTheDocument()
    expect(screen.queryByText('Loading layout…')).not.toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Task' })).toBe(panel)
    expect(panel.isConnected).toBe(true)
  })

  it('takes the panel out of the page while another tab shows, and puts the same element back', async () => {
    await setup()
    const panel = screen.getByRole('complementary', { name: 'Task' })
    await screen.findByRole('region', { name: 'Workflow canvas' })
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Selection' }))
    expect(screen.queryByRole('complementary', { name: 'Task' })).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Task' }))
    expect(screen.getByRole('complementary', { name: 'Task' })).toBe(panel)
  })
})
