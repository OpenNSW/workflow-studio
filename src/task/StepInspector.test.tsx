import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact } from '@/domain/workspace'
import { StepInspector } from '@/task/StepInspector'
import { taskWorkspace } from '@/test/taskWorkspace'

async function setup(edit?: (files: Record<string, string>) => void, onOpen?: () => void) {
  const { workspace } = await taskWorkspace(edit)
  const step = findArtifact(workspace, { bundle: 'b', kind: 'subtask_template', id: 'st' }) as Artifact
  render(
    <Theme>
      <StepInspector workspace={workspace} index={buildReferenceIndex(workspace)} step={step} onOpen={onOpen} />
    </Theme>,
  )
  return screen.getByRole('region', { name: 'Step template' })
}

const step = (members: object) => (files: Record<string, string>) => {
  files['b/st.json'] = JSON.stringify({ id: 'st', ...members })
}

describe('StepInspector', () => {
  it('shows the plugin, its fields with their links and requirements, and what the plugin doesn’t declare', async () => {
    const panel = await setup()
    const text = panel.textContent ?? ''
    expect(within(panel).getByRole('button', { name: 'Copy path b/st.json' })).toHaveAttribute('title', 'b/st.json')
    expect(text).toContain('USER_INPUT')
    expect(text).toContain('suspends')
    expect(text).toContain('out')
    const field = within(panel).getByText('user_jsonforms_id').closest('li')
    expect(field?.textContent).toMatch(/resolved\s*·\s*generic_template\s*·\s*b\/form\.json/)
    expect(field?.textContent).not.toContain('optional')
    expect(text).toContain('Not described by the plugin')
    expect(text).toContain('stray')
  })

  it('shows an absent field with its default, and a value that is not the linked id', async () => {
    const panel = await setup(step({ task_type: 'AUTH_API_CALL', plugin_properties: { service_id: 's', path: '/p' } }))
    const method = within(panel).getByText('method').closest('li')
    expect(method?.textContent).toContain('absent')
    expect(method?.textContent).toContain('default: POST')
    // An optional field the file leaves out waits behind "Show all fields".
    expect(method).not.toBeVisible()
    expect(method).toHaveAttribute('data-unset')
    expect(within(panel).getByText('service_id').closest('li')?.textContent).toContain('required')
  })

  it('says the host must register an opaque plugin, and shows its properties as JSON', async () => {
    const panel = await setup(step({ task_type: 'CUSTOM_TYPE', plugin_properties: { a: { b: 1 } } }))
    expect(panel.textContent).toContain('opaque plugin: the target host must register CUSTOM_TYPE')
    expect(panel.textContent).toContain('plugin_properties')
    expect(panel.textContent).toContain('{"a": {"b": 1}}')
  })

  it('says so when task_type is not a string', async () => {
    const panel = await setup(step({ task_type: null }))
    expect(panel.textContent).toContain('opaque plugin: task_type is not a string')
  })

  it('lists extensions with their phase and properties, and shows odd entries as JSON', async () => {
    const panel = await setup(
      step({
        task_type: 'USER_INPUT',
        extensions: [{ id: 'one', phase: 'PRE', properties: { k: 1 }, spare: true }, 5],
        draft: { command: 'save' },
        other_member: [1],
      }),
    )
    const items = within(panel)
      .getAllByRole('listitem')
      .map((li) => li.textContent ?? '')
    const one = items.find((t) => t.startsWith('one'))
    expect(one).toContain('phase')
    expect(one).toContain('PRE')
    expect(one).toContain('{"k": 1}')
    expect(one).toContain('{"spare": true}')
    expect(items).toContain('5')
    expect(panel.textContent).toContain('{"command": "save"}')
    expect(panel.textContent).toContain('other_member')
  })

  it('shows extensions that are not a list as JSON', async () => {
    const panel = await setup(step({ task_type: 'USER_INPUT', extensions: { a: 1 } }))
    expect(panel.textContent).toContain('{"a": 1}')
  })

  it('shows a conditional requirement as written', async () => {
    const panel = await setup(
      step({ task_type: 'EXTERNAL_REVIEW', plugin_properties: { service_id: 'b', path: '/p' } }),
    )
    expect(within(panel).getByText('path').closest('li')?.textContent).toContain(
      'required when replyToken is not mapped',
    )
  })

  it('shows only the load error, path and position for a step that failed to load', async () => {
    const panel = await setup((files) => {
      files['b/st.json'] = '{\n  "id": "st",\n'
    })
    expect(panel.textContent).toContain('b/st.json')
    expect(panel.textContent).toMatch(/line \d+/)
    expect(panel.textContent).not.toContain('task_type')
    expect(panel.textContent).not.toContain('opaque')
  })

  it('opens a linked workflow through the callback', async () => {
    const onOpen = vi.fn()
    await setup(
      step({
        task_type: 'EXTERNAL_REVIEW',
        plugin_properties: { service_id: 'b', path: '/p', service_workflow_id: 'sub' },
      }),
      onOpen,
    )
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open workflow' }))
    expect(onOpen).toHaveBeenCalledWith({
      screen: 'workflow',
      ref: { bundle: 'b', kind: 'workflow', id: 'sub', version: '' },
    })
  })
})

describe('StepInspector warnings and wrong kinds', () => {
  it('shows the warnings of the step file', async () => {
    const panel = await setup(step({ id: 'other-id', task_type: 'USER_INPUT' }))
    expect(panel.textContent).toContain('other-id')
  })

  it('says an artifact that is not a step template is not one', async () => {
    const { workspace } = await taskWorkspace()
    const macro = findArtifact(workspace, { bundle: 'b', kind: 'workflow', id: 'macro' }) as Artifact
    render(
      <Theme>
        <StepInspector workspace={workspace} index={buildReferenceIndex(workspace)} step={macro} />
      </Theme>,
    )
    expect(screen.getByText('macro is not a step template')).toBeInTheDocument()
  })
})

describe('StepInspector edit and problems', () => {
  async function withEdit(onEdit?: () => void, edit?: (files: Record<string, string>) => void) {
    const { workspace } = await taskWorkspace(edit)
    const stepArtifact = findArtifact(workspace, { bundle: 'b', kind: 'subtask_template', id: 'st' }) as Artifact
    render(
      <Theme>
        <StepInspector
          workspace={workspace}
          index={buildReferenceIndex(workspace)}
          step={stepArtifact}
          onEdit={onEdit}
        />
      </Theme>,
    )
    return screen.getByRole('region', { name: 'Step template' })
  }

  it('has an "Edit step template" button that calls onEdit', async () => {
    const onEdit = vi.fn()
    const panel = await withEdit(onEdit)
    await userEvent.setup().click(within(panel).getByRole('button', { name: 'Edit step template' }))
    expect(onEdit).toHaveBeenCalledTimes(1)
  })

  it('has no edit button without onEdit', async () => {
    expect(within(await withEdit()).queryByRole('button', { name: 'Edit step template' })).toBeNull()
  })

  it('lists a problem of the file at its pointer', async () => {
    const panel = await withEdit(undefined, step({ draft: {} }))
    expect(panel).toHaveTextContent('/draft/command')
  })
})
