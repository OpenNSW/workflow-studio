import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import type { Artifact } from '@/domain/artifacts/types'
import { findArtifact } from '@/domain/workspace'
import { LoadErrorNote } from '@/task/LoadErrorNote'
import { taskWorkspace } from '@/test/taskWorkspace'

describe('LoadErrorNote', () => {
  it('shows the message with its position, and the path', async () => {
    const { workspace } = await taskWorkspace((files) => {
      files['b/tt.json'] = '{\n  "id":\n'
    })
    const broken = findArtifact(workspace, { bundle: 'b', kind: 'task_template', id: 'tt' }) as Artifact
    render(
      <Theme>
        <LoadErrorNote artifact={broken} />
      </Theme>,
    )
    expect(screen.getByText(broken.loadError?.message ?? '?')).toBeInTheDocument()
    expect(screen.getByText('b/tt.json')).toBeInTheDocument()
  })

  it('says the artifact failed to load when it has no error to show', async () => {
    const { workspace } = await taskWorkspace()
    const loaded = findArtifact(workspace, { bundle: 'b', kind: 'task_template', id: 'tt' }) as Artifact
    render(
      <Theme>
        <LoadErrorNote artifact={loaded} />
      </Theme>,
    )
    expect(screen.getByText('This artifact failed to load.')).toBeInTheDocument()
  })
})
