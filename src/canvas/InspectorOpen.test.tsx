import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { Artifact, ArtifactRef } from '@/domain/artifacts/types'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact } from '@/domain/workspace'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { Inspector } from '@/canvas/Inspector'
import { taskWorkspace } from '@/test/taskWorkspace'

async function setup(
  id: string,
  selection: CanvasSelection,
  withOpen = true,
  edit?: (files: Record<string, string>) => void,
  shownBy?: ArtifactRef,
) {
  const { workspace } = await taskWorkspace(edit)
  const artifact = findArtifact(workspace, { bundle: 'b', kind: 'workflow', id }) as Artifact
  if (artifact.model?.kind !== 'workflow') throw new Error('not a workflow')
  const onOpen = vi.fn()
  render(
    <Theme>
      <Inspector
        workspace={workspace}
        artifact={artifact}
        definition={artifact.model.value}
        graph={buildWorkflowGraph(artifact.model.value)}
        index={buildReferenceIndex(workspace)}
        selection={selection}
        onSelect={vi.fn()}
        onOpen={withOpen ? onOpen : undefined}
        shownBy={shownBy}
      />
    </Theme>,
  )
  return { onOpen, artifact }
}

const node = (index: number, id: string): CanvasSelection => ({ element: 'node', index, id })

describe('Inspector open actions', () => {
  it('opens the task of a TASK node with the node as origin', async () => {
    const { onOpen, artifact } = await setup('macro', node(1, 'run'))
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open task tt' }))
    expect(onOpen).toHaveBeenCalledWith(
      { screen: 'task', bundle: 'b', templateId: 'tt', kinds: ['task_template'] },
      { workflow: artifact.ref, nodeId: 'run' },
    )
  })

  it('offers "Open task" even when the template is missing', async () => {
    await setup('macro', node(2, 'lost'))
    expect(screen.getByRole('button', { name: 'Open task missing-template' })).toBeInTheDocument()
    expect(
      screen.getByText('not found: task template or step template missing-template in bundle b'),
    ).toBeInTheDocument()
  })

  it('offers no open button without onOpen', async () => {
    await setup('macro', node(1, 'run'), false)
    expect(screen.queryByRole('button', { name: /open/i })).not.toBeInTheDocument()
  })

  it('opens the workflow of a SAME_TEMPLATE split from its link', async () => {
    const { onOpen, artifact } = await setup('macro', node(3, 'same'))
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open workflow' }))
    expect(onOpen).toHaveBeenCalledWith(
      { screen: 'workflow', ref: { bundle: 'b', kind: 'workflow', id: 'sub', version: '' } },
      { workflow: artifact.ref, nodeId: 'same' },
    )
  })

  it('says a DIFFERENT_TEMPLATES split starts workflows known only at run time, with no button', async () => {
    await setup('macro', node(5, 'various'))
    expect(screen.getByText('The workflows this split starts are known only at run time.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /open/i })).not.toBeInTheDocument()
  })

  it('describes the step template of a task-level TASK node', async () => {
    await setup('task-wf', node(1, 'form'))
    expect(screen.getByRole('region', { name: 'Step template' })).toHaveTextContent('USER_INPUT')
    expect(screen.queryByRole('button', { name: /^Open task/ })).not.toBeInTheDocument()
  })

  it('shows no step template for a TASK node whose step is missing', async () => {
    await setup('task-wf', node(2, 'lost-step'))
    expect(screen.queryByRole('region', { name: 'Step template' })).not.toBeInTheDocument()
    expect(screen.getByText('not found: task template or step template missing-step in bundle b')).toBeInTheDocument()
  })

  it('lists the task templates that use the workflow, and opens one with no origin', async () => {
    const { onOpen } = await setup('task-wf', null)
    expect(screen.getByRole('heading', { name: 'Used by' })).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open task tt' }))
    expect(onOpen).toHaveBeenCalledWith(
      { screen: 'task', bundle: 'b', templateId: 'tt', kinds: ['task_template'] },
      null,
    )
  })

  it('lists no users for a workflow no task template runs', async () => {
    await setup('macro', null)
    expect(screen.queryByRole('heading', { name: 'Used by' })).not.toBeInTheDocument()
  })

  it('keeps the task template that shows the workflow out of "Used by"', async () => {
    await setup('task-wf', null, true, undefined, { bundle: 'b', kind: 'task_template', id: 'tt', version: '' })
    expect(screen.queryByRole('heading', { name: 'Used by' })).not.toBeInTheDocument()
  })

  it('offers "Open workflow" for a split whose target failed to load', async () => {
    const { onOpen, artifact } = await setup('macro', node(3, 'same'), true, (files) => {
      files['b/sub.json'] = '{'
    })
    expect(screen.getByText(/failed to load/)).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open workflow sub' }))
    expect(onOpen).toHaveBeenCalledWith(
      { screen: 'workflow', ref: { bundle: 'b', kind: 'workflow', id: 'sub', version: '' } },
      { workflow: artifact.ref, nodeId: 'same' },
    )
  })

  it('offers no open button for a split whose target is missing', async () => {
    await setup('macro', node(4, 'lost-split'))
    expect(screen.queryByRole('button', { name: /open/i })).not.toBeInTheDocument()
  })
})
