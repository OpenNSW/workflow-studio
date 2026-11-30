import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import { findArtifact } from '@/domain/workspace'
import { ArtifactNotices, Notice } from '@/task/ArtifactNotices'
import { taskWorkspace } from '@/test/taskWorkspace'

describe('ArtifactNotices', () => {
  it('shows one notice per warning', async () => {
    const { workspace } = await taskWorkspace((files) => {
      files['b/tt.json'] = JSON.stringify({ id: 'other', workflow_id: 'task-wf' })
    })
    const artifact = findArtifact(workspace, { bundle: 'b', kind: 'task_template', id: 'tt' }) as Artifact
    expect(artifact.warnings).toHaveLength(1)
    render(
      <Theme>
        <ArtifactNotices artifact={artifact} />
      </Theme>,
    )
    expect(screen.getByText(artifact.warnings[0].message)).toBeInTheDocument()
  })

  it('shows nothing for an artifact without warnings', async () => {
    const { workspace } = await taskWorkspace()
    const artifact = findArtifact(workspace, { bundle: 'b', kind: 'task_template', id: 'tt' }) as Artifact
    render(
      <Theme>
        <ArtifactNotices artifact={artifact} />
      </Theme>,
    )
    expect(document.body.textContent).toBe('')
  })
})

describe('Notice', () => {
  it('shows its text', () => {
    render(
      <Theme>
        <Notice color="red" icon="info">
          hello
        </Notice>
      </Theme>,
    )
    expect(screen.getByText('hello')).toBeInTheDocument()
  })
})

describe('ArtifactNotices problems', () => {
  it('shows one notice per problem, with its pointer, before the warnings', async () => {
    const { workspace } = await taskWorkspace((files) => {
      files['b/tt.json'] = JSON.stringify({ id: 'other', workflow_id: 'task-wf', read: { roles: ['', null] } })
    })
    const artifact = findArtifact(workspace, { bundle: 'b', kind: 'task_template', id: 'tt' }) as Artifact
    const { container } = render(
      <Theme>
        <ArtifactNotices artifact={artifact} />
      </Theme>,
    )
    const text = container.textContent ?? ''
    expect(text).toContain('/read/roles/0')
    expect(text).toContain('/read/roles/1')
    expect(text.indexOf('/read/roles/0')).toBeLessThan(text.indexOf(artifact.warnings[0].message))
  })
})
