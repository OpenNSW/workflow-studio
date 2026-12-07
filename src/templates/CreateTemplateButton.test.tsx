import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import type { Artifact } from '@/domain/artifacts/types'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact } from '@/domain/workspace'
import { loadFixture } from '@/test/acceptance/canvasApp'
import { CreateTemplateButton } from '@/templates/CreateTemplateButton'

const MACRO = 'npqs/npqs_visual_sample_draw/workflow.json'

async function setup(withCreate: boolean, nodeId: string) {
  const { workspace, store } = await loadFixture('workspace-npqs', (files) => {
    const wf = JSON.parse(files[MACRO]) as { nodes: object[] }
    wf.nodes.push({ id: 'lonely', type: 'TASK' })
    files[MACRO] = JSON.stringify(wf, null, 2) + '\n'
  })
  const workflow = findArtifact(workspace, {
    bundle: 'npqs',
    kind: 'workflow',
    id: 'npqs_visual_sample_draw',
  }) as Artifact
  const nodes = workflow.model?.kind === 'workflow' ? workflow.model.value.nodes : []
  const edit = {
    seam: { ref: workflow.ref, saveStepsWith: () => [], lock: () => () => {}, commitSaved: () => {} },
    ...(withCreate ? { create: { workspace, store, onWorkspaceChange: () => {} } } : {}),
  } as unknown as InspectorEditApi
  render(
    <Theme>
      <CreateTemplateButton
        workspace={workspace}
        index={buildReferenceIndex(workspace)}
        workflow={workflow}
        nodeIndex={nodes.findIndex((n) => n.id === nodeId)}
        edit={edit}
        onOpen={vi.fn()}
      />
    </Theme>,
  )
}

describe('CreateTemplateButton', () => {
  it('offers "Create task" for a macro TASK that names no template, and opens its dialog', async () => {
    await setup(true, 'lonely')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Create task' }))
    expect(await screen.findByRole('dialog', { name: 'Create task' })).toBeInTheDocument()
  })

  it('offers nothing for a node whose template resolves, or one that is not a TASK', async () => {
    await setup(true, 'review_application')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('offers nothing without write access', async () => {
    await setup(false, 'lonely')
    expect(screen.queryByRole('button')).toBeNull()
  })
})
