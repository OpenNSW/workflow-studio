import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact } from '@/domain/workspace'
import { TaskTemplatePanel } from '@/task/TaskTemplatePanel'
import { taskWorkspace } from '@/test/taskWorkspace'

async function setup(edit?: (files: Record<string, string>) => void) {
  const { workspace } = await taskWorkspace(edit)
  const template = findArtifact(workspace, { bundle: 'b', kind: 'task_template', id: 'tt' }) as Artifact
  render(
    <Theme>
      <TaskTemplatePanel workspace={workspace} index={buildReferenceIndex(workspace)} template={template} />
    </Theme>,
  )
  return screen.getByRole('region', { name: 'Task template' })
}

describe('TaskTemplatePanel', () => {
  it('shows the fields, the read roles and the two links', async () => {
    const panel = await setup()
    const text = panel.textContent ?? ''
    expect(text).toContain('APPLICATION')
    expect(text).toContain('Yes')
    expect(within(panel).getByText('officer')).toBeInTheDocument()
    expect(text).toMatch(/resolved\s*·\s*workflow\s*·\s*b\/task_wf\.json/)
    expect(text).toMatch(/resolved\s*·\s*generic_template\s*·\s*b\/render\.json/)
  })

  it('shows members it doesn’t model, including those of read, as JSON', async () => {
    const text = (await setup()).textContent ?? ''
    expect(text).toContain('extra')
    expect(text).toContain('read.other')
  })

  it('says "not set" for a missing type and claimable, and shows a wrong-typed value as JSON', async () => {
    const panel = await setup((files) => {
      files['b/tt.json'] = JSON.stringify({ id: 'tt', read: ['x'], workflow_id: 'task-wf' })
    })
    expect(within(panel).getAllByText('not set').length).toBeGreaterThanOrEqual(3)
    expect(panel.textContent).toContain('read["x"]')
  })

  it('marks a link that isn’t there, and shows an empty roles list as none', async () => {
    const panel = await setup((files) => {
      files['b/tt.json'] = JSON.stringify({ id: 'tt', read: { roles: [] }, workflow_id: 'nope' })
    })
    expect(panel.textContent).toContain('not found: workflow nope in bundle b')
    expect(within(panel).getByText('none')).toBeInTheDocument()
  })

  it('renders nothing for an artifact that isn’t a loaded task template', async () => {
    const { workspace } = await taskWorkspace()
    const macro = findArtifact(workspace, { bundle: 'b', kind: 'workflow', id: 'macro' }) as Artifact
    render(
      <Theme>
        <TaskTemplatePanel workspace={workspace} index={buildReferenceIndex(workspace)} template={macro} />
      </Theme>,
    )
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })
})

describe('TaskTemplatePanel warnings', () => {
  it('shows the file’s own id and the warning when it differs from the manifest row', async () => {
    const panel = await setup((files) => {
      files['b/tt.json'] = JSON.stringify({ id: 'file-id', workflow_id: 'task-wf' })
    })
    expect(within(panel).getByText('file-id').closest('.rt-DataListItem')).toHaveTextContent(/^File id/)
    const { workspace } = await taskWorkspace((files) => {
      files['b/tt.json'] = JSON.stringify({ id: 'file-id', workflow_id: 'task-wf' })
    })
    const warning = findArtifact(workspace, { bundle: 'b', kind: 'task_template', id: 'tt' })?.warnings[0]
    expect(panel.textContent).toContain(warning?.message)
  })
})

describe('TaskTemplatePanel edit', () => {
  async function withEdit(onEdit?: () => void, edit?: (files: Record<string, string>) => void) {
    const { workspace } = await taskWorkspace(edit)
    const template = findArtifact(workspace, { bundle: 'b', kind: 'task_template', id: 'tt' }) as Artifact
    render(
      <Theme>
        <TaskTemplatePanel
          workspace={workspace}
          index={buildReferenceIndex(workspace)}
          template={template}
          onEdit={onEdit}
        />
      </Theme>,
    )
    return screen.getByRole('region', { name: 'Task template' })
  }

  it('has an "Edit task template" button that calls onEdit, and none without onEdit', async () => {
    const onEdit = vi.fn()
    const panel = await withEdit(onEdit)
    await userEvent.setup().click(within(panel).getByRole('button', { name: 'Edit task template' }))
    expect(onEdit).toHaveBeenCalledTimes(1)
  })

  it('has no edit button without onEdit', async () => {
    const panel = await withEdit()
    expect(within(panel).queryByRole('button', { name: 'Edit task template' })).toBeNull()
  })

  it('lists a problem of the file at its pointer', async () => {
    const panel = await withEdit(undefined, (files) => {
      files['b/tt.json'] = JSON.stringify({ id: 'tt', workflow_id: 'task-wf', read: { roles: ['a', ''] } })
    })
    expect(panel).toHaveTextContent('/read/roles/1')
    expect(panel).toHaveTextContent('TNSW would refuse this file')
  })
})

describe('TaskTemplatePanel layout', () => {
  it('heads the panel with its render config’s title, shows its id once, and its path only in a tooltip', async () => {
    const panel = await setup()
    const heading = within(panel).getByRole('heading', { name: 'Render' })
    expect(heading.querySelector('code')).toBeNull()
    expect(within(panel).getAllByText('tt')).toHaveLength(1)
    expect(panel.textContent).not.toContain('b/tt.json')
    expect(within(panel).getByRole('button', { name: 'Copy path b/tt.json' })).toHaveAttribute('title', 'b/tt.json')
  })

  it('labels rows in words, keeps keys off screen, and shows the type as a badge and the roles as chips', async () => {
    const panel = await setup()
    const labels = [...panel.querySelectorAll('.rt-DataListLabel')]
    expect(labels.map((l) => l.getAttribute('title'))).toContain('Render config · JSON key: render_config_id')
    expect(within(panel).getByText('APPLICATION')).toHaveClass('rt-Badge')
    expect(within(within(panel).getByRole('list', { name: 'Roles' })).getByText('officer')).toBeInTheDocument()
  })

  it('links the render config by id, as its title is the heading already', async () => {
    const panel = await setup()
    const row = within(panel).getByText('Render config').closest('.rt-DataListItem') as HTMLElement
    expect(within(row).getByText('tt:render')).toBeInTheDocument()
  })

  it('hides the empty type and claimable until "Show all fields"', async () => {
    const panel = await setup((files) => {
      files['b/tt.json'] = JSON.stringify({ id: 'tt', workflow_id: 'task-wf', render_config_id: 'tt:render' })
    })
    const claimable = within(panel).getByText('Claimable').closest('.rt-DataListItem')
    expect(claimable).not.toBeVisible()
    await userEvent.setup().click(within(panel).getByRole('button', { name: 'Show all fields (3 empty)' }))
    expect(claimable).toBeVisible()
  })
})
