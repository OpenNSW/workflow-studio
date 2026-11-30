import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import { referenceAt } from '@/domain/drilldown'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { ReferenceLink } from '@/task/ReferenceLink'
import { taskWorkspace } from '@/test/taskWorkspace'

function linkOf(workspace: Workspace, bundle: string, kind: string, id: string, pointer: string) {
  const from = findArtifact(workspace, { bundle, kind, id }) as Artifact
  return referenceAt(buildReferenceIndex(workspace), from.ref, pointer)
}

describe('ReferenceLink', () => {
  it('shows the value as it is when there is no reference', () => {
    render(
      <Theme>
        <ReferenceLink workspace={{} as Workspace} reference={undefined} value={{ a: 1 }} />
      </Theme>,
    )
    expect(screen.getByText('{"a": 1}')).toBeInTheDocument()
  })

  it('shows "not set" without a reference or a value', () => {
    render(
      <Theme>
        <ReferenceLink workspace={{} as Workspace} reference={undefined} value={undefined} />
      </Theme>,
    )
    expect(screen.getByText('not set')).toBeInTheDocument()
  })

  it('shows a resolved link with its kind and path, and opens a task with its button', async () => {
    const { workspace } = await taskWorkspace()
    const onOpen = vi.fn()
    render(
      <Theme>
        <ReferenceLink
          workspace={workspace}
          reference={linkOf(workspace, 'b', 'workflow', 'macro', '/nodes/1/task_template_id')}
          value="tt"
          onOpen={onOpen}
        />
      </Theme>,
    )
    expect(document.body.textContent).toMatch(/resolved\s*·\s*task_template\s*·\s*b\/tt\.json/)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open task' }))
    expect(onOpen).toHaveBeenCalledWith({ screen: 'task', bundle: 'b', templateId: 'tt', kinds: ['task_template'] })
  })

  it('names the target of a cross-bundle button', async () => {
    const { workspace } = await taskWorkspace()
    const reference = linkOf(workspace, 'b', 'workflow', 'macro', '/nodes/3/task_template_id')
    const other = findArtifact(workspace, { bundle: 'c', kind: 'workflow', id: 'other' }) as Artifact
    render(
      <Theme>
        <ReferenceLink
          workspace={workspace}
          reference={reference && { ...reference, target: other.ref }}
          value="sub"
          onOpen={vi.fn()}
        />
      </Theme>,
    )
    expect(screen.getByRole('button', { name: /^Open/ })).toHaveAccessibleName(
      'Open workflow in c: workflow other in bundle c',
    )
  })

  it('offers no button without onOpen, or for a target that can’t be opened', async () => {
    const { workspace } = await taskWorkspace()
    const task = linkOf(workspace, 'b', 'workflow', 'macro', '/nodes/1/task_template_id')
    const { unmount } = render(
      <Theme>
        <ReferenceLink workspace={workspace} reference={task} value="tt" />
      </Theme>,
    )
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    unmount()
    render(
      <Theme>
        <ReferenceLink
          workspace={workspace}
          reference={linkOf(workspace, 'b', 'task_template', 'tt', '/render_config_id')}
          value="tt:render"
          onOpen={vi.fn()}
        />
      </Theme>,
    )
    expect(screen.queryByRole('button', { name: /^Open/ })).not.toBeInTheDocument()
  })

  it('shows the not-found message for a missing target, with no button', async () => {
    const { workspace } = await taskWorkspace()
    render(
      <Theme>
        <ReferenceLink
          workspace={workspace}
          reference={linkOf(workspace, 'b', 'workflow', 'macro', '/nodes/2/task_template_id')}
          value="missing-template"
          onOpen={vi.fn()}
        />
      </Theme>,
    )
    expect(
      screen.getByText('not found: task template or step template missing-template in bundle b'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('shows the load error of a broken target, with no button', async () => {
    const { workspace } = await taskWorkspace((files) => {
      files['b/tt.json'] = '{\n'
    })
    const broken = findArtifact(workspace, { bundle: 'b', kind: 'task_template', id: 'tt' }) as Artifact
    render(
      <Theme>
        <ReferenceLink
          workspace={workspace}
          reference={linkOf(workspace, 'b', 'workflow', 'macro', '/nodes/1/task_template_id')}
          value="tt"
          onOpen={vi.fn()}
        />
      </Theme>,
    )
    expect(document.body.textContent).toContain('failed to load')
    expect(document.body.textContent).not.toContain(broken.loadError?.message ?? '?')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('makes the id of a resolved task template a link to its editor, next to the open button', async () => {
    const { workspace } = await taskWorkspace()
    const onOpen = vi.fn()
    render(
      <Theme>
        <ReferenceLink
          workspace={workspace}
          reference={linkOf(workspace, 'b', 'workflow', 'macro', '/nodes/1/task_template_id')}
          value="tt"
          onOpen={onOpen}
        />
      </Theme>,
    )
    await userEvent.setup().click(screen.getByRole('button', { name: 'tt' }))
    expect(onOpen).toHaveBeenCalledWith({
      screen: 'template',
      ref: { bundle: 'b', kind: 'task_template', id: 'tt', version: '' },
    })
    expect(screen.getByRole('button', { name: 'Open task' })).toBeInTheDocument()
  })

  it('leaves the id as text without onOpen, with the open button hidden on request, and for a missing target', async () => {
    const { workspace } = await taskWorkspace()
    const task = linkOf(workspace, 'b', 'workflow', 'macro', '/nodes/1/task_template_id')
    const { unmount } = render(
      <Theme>
        <ReferenceLink workspace={workspace} reference={task} value="tt" />
      </Theme>,
    )
    expect(screen.queryByRole('button', { name: 'tt' })).toBeNull()
    unmount()
    const hidden = render(
      <Theme>
        <ReferenceLink workspace={workspace} reference={task} value="tt" onOpen={vi.fn()} openButton={false} />
      </Theme>,
    )
    expect(screen.getByRole('button', { name: 'tt' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open task' })).toBeNull()
    hidden.unmount()
    render(
      <Theme>
        <ReferenceLink
          workspace={workspace}
          reference={linkOf(workspace, 'b', 'workflow', 'macro', '/nodes/2/task_template_id')}
          value="gone"
          onOpen={vi.fn()}
        />
      </Theme>,
    )
    expect(screen.queryByRole('button')).toBeNull()
  })
})
