import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { WorkflowEditSeam } from '@/canvas/useWorkflowEditor'
import type { Artifact } from '@/domain/artifacts/types'
import { StudioError } from '@/domain/storage'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { loadFixture } from '@/test/acceptance/canvasApp'
import { addStep, descriptorText, minimalDescriptor } from '@/test/acceptance/pluginFixtures'
import { spyStore } from '@/test/acceptance/spyStore'
import { CreateStepDialog, CreateTaskDialog } from '@/templates/CreateDialogs'

const MACRO = 'npqs/npqs_visual_sample_draw/workflow.json'
const TASK_WF = 'npqs/npqs_visual_sample_draw/review_workflow.json'

type Files = Record<string, string>

/** Appends a TASK node `lonely` with no template to the workflow file at `path`. */
function addLonely(files: Files, path: string): void {
  const wf = JSON.parse(files[path]) as { nodes: object[] }
  wf.nodes.push({ id: 'lonely', type: 'TASK', name: 'Lonely one' })
  files[path] = JSON.stringify(wf, null, 2) + '\n'
}

function fakeSeam(overrides: Partial<WorkflowEditSeam> = {}) {
  const release = vi.fn()
  const commitSaved = vi.fn()
  const seam: WorkflowEditSeam = {
    ref: { bundle: 'npqs', kind: 'workflow', id: 'w', version: '' },
    saveStepsWith: () => [],
    lock: () => release,
    commitSaved,
    ...overrides,
  }
  return { seam, release, commitSaved }
}

async function setup(workflowPath: string, edit: (files: Files) => void = () => {}) {
  const { store: memory, workspace } = await loadFixture('workspace-npqs', (files) => {
    addLonely(files, workflowPath)
    edit(files)
  })
  const { store, calls } = spyStore(memory)
  const id = workflowPath === MACRO ? 'npqs_visual_sample_draw' : 'npqs-visual-sample-draw--review-workflow'
  const workflow = findArtifact(workspace, { bundle: 'npqs', kind: 'workflow', id }) as Artifact
  const nodeIndex =
    workflow.model?.kind === 'workflow' ? workflow.model.value.nodes.findIndex((n) => n.id === 'lonely') : -1
  return { store, calls, workspace, workflow, nodeIndex, user: userEvent.setup() }
}

const onWorkspaceChange = () => {}

async function create(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await screen.findByRole('dialog')
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Create' })).toBeEnabled())
  await user.click(within(dialog).getByRole('button', { name: 'Create' }))
  return dialog
}

describe('CreateTaskDialog', () => {
  it('starts from the node: its kebab-case id, a folder beside the macro and its name as the render title', async () => {
    const { workspace, workflow, nodeIndex, store } = await setup(MACRO)
    const { seam } = fakeSeam()
    render(
      <Theme>
        <CreateTaskDialog
          workspace={workspace}
          workflow={workflow}
          nodeIndex={nodeIndex}
          seam={seam}
          store={store}
          onWorkspaceChange={onWorkspaceChange}
          onCreated={() => {}}
          onClose={() => {}}
        />
      </Theme>,
    )
    expect(screen.getByLabelText<HTMLInputElement>('Task id').value).toBe('lonely')
    expect(screen.getByLabelText<HTMLInputElement>('Folder').value).toBe('npqs_visual_sample_draw/lonely')
  })

  it('writes the files, commits the edit before it releases the lock, and opens the new task', async () => {
    const { workspace, workflow, nodeIndex, store, calls, user } = await setup(MACRO)
    const order: string[] = []
    const { seam, release } = fakeSeam({
      lock: () => () => {
        order.push('release')
        release()
      },
      commitSaved: () => void order.push('commit'),
    })
    const onCreated = vi.fn()
    const onClose = vi.fn()
    const changed = vi.fn()
    render(
      <Theme>
        <CreateTaskDialog
          workspace={workspace}
          workflow={workflow}
          nodeIndex={nodeIndex}
          seam={seam}
          store={store}
          onWorkspaceChange={changed}
          onCreated={onCreated}
          onClose={onClose}
        />
      </Theme>,
    )
    await create(user)
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(calls).toHaveLength(1)
    expect(order).toEqual(['commit', 'release'])
    expect(onCreated).toHaveBeenCalledWith({
      screen: 'task',
      bundle: 'npqs',
      templateId: 'lonely',
      kinds: ['task_template'],
    })
    expect(changed).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalled()
  })

  it('releases the lock and shows the message when the files can not be created', async () => {
    const { workspace, workflow, nodeIndex, store, calls, user } = await setup(MACRO)
    const { seam, release, commitSaved } = fakeSeam()
    render(
      <Theme>
        <CreateTaskDialog
          workspace={workspace}
          workflow={workflow}
          nodeIndex={nodeIndex}
          seam={seam}
          store={store}
          onWorkspaceChange={onWorkspaceChange}
          onCreated={() => {}}
          onClose={() => {}}
        />
      </Theme>,
    )
    const id = screen.getByLabelText('Task id')
    await user.clear(id)
    await user.type(id, 'npqs-visual-sample-draw--review')
    await create(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists')
    expect(release).toHaveBeenCalledTimes(1)
    expect(calls).toHaveLength(0)
    expect(commitSaved).not.toHaveBeenCalled()
  })

  it('shows the conflict message of a stale editor session and releases the lock', async () => {
    const { workspace, workflow, nodeIndex, store, user } = await setup(MACRO)
    const { seam, release } = fakeSeam({
      saveStepsWith: () => {
        throw new StudioError('conflict', 'changed', MACRO)
      },
    })
    render(
      <Theme>
        <CreateTaskDialog
          workspace={workspace}
          workflow={workflow}
          nodeIndex={nodeIndex}
          seam={seam}
          store={store}
          onWorkspaceChange={onWorkspaceChange}
          onCreated={() => {}}
          onClose={() => {}}
        />
      </Theme>,
    )
    await create(user)
    expect(await screen.findByRole('alert')).toHaveTextContent(`${MACRO} changed since this editor opened it`)
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('shows what the save check refused, and writes nothing', async () => {
    const { workspace, workflow, nodeIndex, store, calls, user } = await setup(MACRO)
    // A step that writes a workflow with no START node makes the minimum save check refuse the change.
    const { seam } = fakeSeam({
      saveStepsWith: () => [
        async (ws: Workspace) => {
          const { prepareArtifactSave } = await import('@/domain/workspace')
          return prepareArtifactSave(ws, workflow.ref, { id: workflow.ref.id, nodes: [], edges: [] })
        },
      ],
    })
    render(
      <Theme>
        <CreateTaskDialog
          workspace={workspace}
          workflow={workflow}
          nodeIndex={nodeIndex}
          seam={seam}
          store={store}
          onWorkspaceChange={onWorkspaceChange}
          onCreated={() => {}}
          onClose={() => {}}
        />
      </Theme>,
    )
    await create(user)
    expect(await screen.findByRole('alert')).toHaveTextContent(/Nothing was created: .*START/)
    expect(calls).toHaveLength(0)
  })
})

describe('CreateStepDialog', () => {
  async function renderStep(edit?: (files: Files) => void) {
    const ctx = await setup(TASK_WF, edit)
    const fake = fakeSeam()
    const onCreated = vi.fn()
    render(
      <Theme>
        <CreateStepDialog
          workspace={ctx.workspace}
          workflow={ctx.workflow}
          nodeIndex={ctx.nodeIndex}
          seam={fake.seam}
          store={ctx.store}
          onWorkspaceChange={onWorkspaceChange}
          onCreated={onCreated}
          onClose={() => {}}
        />
      </Theme>,
    )
    return { ...ctx, ...fake, onCreated }
  }

  it('defaults the step id to the task id and node, and the path beside the task workflow', async () => {
    const { user } = await renderStep()
    expect(screen.getByLabelText<HTMLInputElement>('Step id').value).toBe('npqs-visual-sample-draw--review--lonely')
    await user.type(screen.getByLabelText('Task type'), 'USER_INPUT')
    expect(screen.getByLabelText<HTMLInputElement>('Path').value).toBe('npqs_visual_sample_draw/lonely.json')
  })

  it('needs a task type before it can create', async () => {
    await renderStep()
    await screen.findByRole('dialog')
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled()
  })

  it('refuses an empty output namespace when the plugin requires one', async () => {
    const { user, calls, release } = await renderStep((files) => {
      files['plugins/NEEDS_NS.json'] = descriptorText(
        minimalDescriptor('NEEDS_NS', { type: 'object' }, { outputNamespace: 'required' }),
      )
      addStep(files, 'npqs', 'npqs_visual_sample_draw/other.json', { id: 'other', task_type: 'NEEDS_NS' })
    })
    await user.type(screen.getByLabelText('Task type'), 'NEEDS_NS')
    expect(screen.getByText('The plugin requires one.')).toBeInTheDocument()
    await create(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('NEEDS_NS needs an output namespace')
    expect(calls).toHaveLength(0)
    expect(release).not.toHaveBeenCalled()
  })

  it('creates the step with its prefilled properties and opens it', async () => {
    const { user, calls, onCreated } = await renderStep()
    await user.type(screen.getByLabelText('Task type'), 'AUTH_API_CALL')
    await user.type(screen.getByLabelText('Output namespace'), 'stamp')
    await create(user)
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(onCreated).toHaveBeenCalledWith({
      bundle: 'npqs',
      kind: 'subtask_template',
      id: 'npqs-visual-sample-draw--review--lonely',
      version: '',
    })
    const write = calls[0].writes.find((w) => w.path === 'npqs/npqs_visual_sample_draw/lonely.json')
    expect(JSON.parse(write?.text ?? '{}')).toMatchObject({
      task_type: 'AUTH_API_CALL',
      plugin_properties: { service_id: 'tnsw' },
    })
  })
})
