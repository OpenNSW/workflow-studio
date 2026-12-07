import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { NewWorkflowDialog } from '@/workspace/NewWorkflowDialog'
import { creatableBundles } from '@/workspace/creatableBundles'

const FILES = {
  'a/manifest.json': JSON.stringify({
    artifacts: [{ id: 'old', kind: 'workflow', version: '', path: 'old/workflow.json' }],
  }),
  'a/old/workflow.json': JSON.stringify({ id: 'old', nodes: [{ id: 'start', type: 'START' }], edges: [] }),
  'b/manifest.json': '{',
}

async function show() {
  const store = createMemoryStore(FILES)
  const workspace = await openWorkspace(store)
  const onCreated = vi.fn()
  const onClose = vi.fn()
  render(
    <Theme>
      <NewWorkflowDialog
        workspace={workspace}
        store={store}
        defaultBundle="b"
        onClose={onClose}
        onCreated={onCreated}
      />
    </Theme>,
  )
  return { store, workspace, onCreated, onClose }
}

describe('creatableBundles', () => {
  it('leaves out a bundle whose manifest did not load', async () => {
    expect(creatableBundles(await openWorkspace(createMemoryStore(FILES)))).toEqual(['a'])
  })
})

describe('NewWorkflowDialog', () => {
  it('starts with the first bundle when the default can’t hold a workflow, and disables Create without an id', async () => {
    await show()
    expect(screen.getByLabelText<HTMLSelectElement>('Bundle').value).toBe('a')
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled()
  })

  it('follows the id with its path until the path is edited', async () => {
    const user = userEvent.setup()
    await show()
    await user.type(screen.getByLabelText('Workflow id'), 'flow')
    expect(screen.getByLabelText<HTMLInputElement>('Path').value).toBe('flow/workflow.json')
    await user.clear(screen.getByLabelText('Path'))
    await user.type(screen.getByLabelText('Path'), 'custom.json')
    await user.type(screen.getByLabelText('Workflow id'), '2')
    expect(screen.getByLabelText<HTMLInputElement>('Path').value).toBe('custom.json')
  })

  it('creates the workflow, reports it with a merge into the workspace, and closes', async () => {
    const user = userEvent.setup()
    const { store, workspace, onCreated, onClose } = await show()
    await user.type(screen.getByLabelText('Workflow id'), 'flow')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(onClose).toHaveBeenCalled()
    expect(store.files()['a/flow/workflow.json']).toBeDefined()
    const { ref, merge } = onCreated.mock.calls[0][0] as {
      ref: never
      merge: (w: typeof workspace) => typeof workspace
    }
    expect(findArtifact(merge(workspace), ref)?.loadError).toBeNull()
  })

  it('shows why a workflow could not be created and keeps the dialog open', async () => {
    const user = userEvent.setup()
    const { onClose, store } = await show()
    await user.type(screen.getByLabelText('Workflow id'), 'old')
    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/already exists/)
    expect(onClose).not.toHaveBeenCalled()
    expect(Object.keys(store.files())).not.toContain('a/old/.layout/workflow.layout')
  })
})
