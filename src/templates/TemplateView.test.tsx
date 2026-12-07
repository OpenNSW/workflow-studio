import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { createTemplateDrafts, TemplateDraftsContext, type TemplateDrafts } from '@/app/templateDrafts'
import { UnsavedGuardProvider, useUnsavedGuardState } from '@/app/unsavedGuard'
import type { OpenedWorkspace } from '@/client/studioClient'
import type { ArtifactRef } from '@/domain/artifacts/types'
import type { Workspace } from '@/domain/workspace'
import { loadFixture, ROOT } from '@/test/acceptance/canvasApp'
import { spyStore } from '@/test/acceptance/spyStore'
import { TemplateView } from '@/templates/TemplateView'

const TASK: ArtifactRef = {
  bundle: 'npqs',
  kind: 'task_template',
  id: 'npqs-visual-sample-draw--review',
  version: '',
}
const STEP: ArtifactRef = { ...TASK, kind: 'subtask_template', id: 'npqs-visual-sample-draw--officer-review' }
const RENDER: ArtifactRef = { ...TASK, kind: 'generic_template', id: 'npqs-visual-sample-draw--review:render' }

type Guard = ReturnType<typeof useUnsavedGuardState>

/** Hands the guard of the provider to the test. */
function Probe({ onGuard }: { onGuard: (guard: Guard) => void }) {
  onGuard(useUnsavedGuardState())
  return null
}

async function show(
  target: ArtifactRef,
  edit?: (files: Record<string, string>) => void,
  drafts: TemplateDrafts = createTemplateDrafts(),
  readOnly = false,
) {
  const { store: memory, workspace } = await loadFixture('workspace-npqs', edit)
  const { store, calls } = spyStore(memory)
  const opened: OpenedWorkspace = { root: ROOT, selectedBundle: 'npqs', store, workspace }
  const onWorkspaceChange = vi.fn<(update: (current: Workspace) => Workspace) => void>()
  let guard: Guard | null = null
  // The app's workspace changes with what a save writes, as it does in the app.
  function Host() {
    const [current, setCurrent] = useState(opened)
    return (
      <Theme>
        <TemplateDraftsContext.Provider value={drafts}>
          <UnsavedGuardProvider>
            <TemplateView
              opened={current}
              target={target}
              readOnly={readOnly}
              onWorkspaceChange={(update) => {
                onWorkspaceChange(update)
                setCurrent((o) => ({ ...o, workspace: update(o.workspace) }))
              }}
            />
            <Probe onGuard={(g) => (guard = g)} />
          </UnsavedGuardProvider>
        </TemplateDraftsContext.Provider>
      </Theme>
    )
  }
  const view = render(<Host />)
  return { ...view, calls, onWorkspaceChange, memory, user: userEvent.setup(), dirty: () => guard?.hasDirty() === true }
}

describe('TemplateView in view mode', () => {
  it('shows the fields as values nobody can change, with no Save and no status', async () => {
    await show(TASK, undefined, createTemplateDrafts(), true)
    const form = screen.getByRole('form', { name: `Task template ${TASK.id}` })
    expect(within(form).queryByRole('button', { name: 'Save' })).toBeNull()
    expect(within(form).queryByRole('status')).toBeNull()
    for (const box of within(form).getAllByRole('textbox')) {
      expect(box).toHaveAttribute('readonly')
      expect(box).toBeEnabled()
    }
    for (const toggle of within(form).getAllByRole('switch')) expect(toggle).toBeDisabled()
  })

  it('keeps the render preview’s state picker working', async () => {
    const { user } = await show(RENDER, undefined, createTemplateDrafts(), true)
    const picker = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Preview state' })
    expect(picker).toBeEnabled()
    const other = [...picker.options].find((o) => o.value !== picker.value)
    expect(other).toBeDefined()
    await user.selectOptions(picker, other!.value)
    expect(picker.value).toBe(other!.value)
  })

  it('does not save on Ctrl+S', async () => {
    const { user, calls } = await show(TASK, undefined, createTemplateDrafts(), true)
    await user.keyboard('{Control>}s{/Control}')
    expect(calls).toHaveLength(0)
  })

  it('offers Save and editable fields in edit mode', async () => {
    await show(TASK)
    const form = screen.getByRole('form', { name: `Task template ${TASK.id}` })
    expect(within(form).getByRole('button', { name: 'Save' })).toBeInTheDocument()
    for (const box of within(form).getAllByRole('textbox')) expect(box).toBeEnabled()
  })
})

describe('TemplateView', () => {
  it('shows the editor of each kind in a form named by kind and id', async () => {
    for (const [target, name] of [
      [TASK, `Task template ${TASK.id}`],
      [STEP, `Step template ${STEP.id}`],
      [RENDER, `Render config ${RENDER.id}`],
    ] as const) {
      const { unmount } = await show(target)
      expect(screen.getByRole('form', { name })).toBeInTheDocument()
      unmount()
    }
  })

  it('says when the artifact is not in the workspace', async () => {
    await show({ ...TASK, id: 'missing' })
    expect(screen.getByRole('alert')).toHaveTextContent('not found')
  })

  it('says when the artifact is not one of the editable kinds', async () => {
    await show({ ...TASK, kind: 'generic_template', id: 'npqs-sample-draw--submission-view' })
    expect(screen.getByText(/can't be edited here/)).toBeInTheDocument()
  })

  it('shows the load error of a file that did not load', async () => {
    await show(TASK, (files) => {
      files['npqs/npqs_visual_sample_draw/task_template.json'] = '{'
    })
    expect(screen.getByRole('alert')).toHaveTextContent(/line 1/)
  })

  it('has Save disabled and says "No changes" while the draft is clean', async () => {
    await show(TASK)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('No changes')
  })

  it('registers an unsaved draft with the guard, and clears it once the draft matches the file', async () => {
    const { user, dirty } = await show(TASK)
    expect(dirty()).toBe(false)
    const claimable = screen.getByRole('switch', { name: 'claimable' })
    await user.click(claimable)
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes')
    expect(dirty()).toBe(true)
    await user.click(claimable)
    expect(screen.getByRole('status')).toHaveTextContent('No changes')
    expect(dirty()).toBe(false)
  })

  it('lists the problems of a file core would refuse, enables Save and refuses it with the pointer', async () => {
    const { user, calls } = await show(TASK, (files) => {
      files['npqs/npqs_visual_sample_draw/task_template.json'] = files[
        'npqs/npqs_visual_sample_draw/task_template.json'
      ].replace('"officer"', '""')
    })
    expect(screen.getByRole('form')).toHaveTextContent('/read/roles/0')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('/read/roles/0')
    expect(calls).toHaveLength(0)
  })

  it('saves with Save, tells the app what was written and reads "Saved"', async () => {
    const { user, calls, onWorkspaceChange } = await show(TASK)
    await user.click(screen.getByRole('switch', { name: 'claimable' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    await waitFor(() => expect(onWorkspaceChange).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'))
  })

  it('saves with Ctrl+S, committing the focused field first', async () => {
    const { user, calls } = await show(TASK)
    const type = screen.getByRole('textbox', { name: 'type' })
    await user.clear(type)
    await user.type(type, 'REVIEW')
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(calls).toHaveLength(1))
    const text = calls[0].writes[0].text
    expect(text).toContain('"type": "REVIEW"')
  })

  it('shows the refusal of a store failure and keeps the draft', async () => {
    const { user, memory } = await show(TASK)
    const claimable = screen.getByRole('switch', { name: 'claimable' })
    await user.click(claimable)
    memory.setFile('npqs/npqs_visual_sample_draw/task_template.json', '{"id": "x"}')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText(/changed outside the studio/)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes')
  })

  it('shows an unsaved draft again when the editor is shown again, and not once it was saved', async () => {
    const drafts = createTemplateDrafts()
    const first = await show(TASK, undefined, drafts)
    await first.user.click(screen.getByRole('switch', { name: 'claimable' }))
    first.unmount()
    const second = await show(TASK, undefined, drafts)
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes')
    expect(screen.getByRole('switch', { name: 'claimable' })).toHaveAttribute('aria-checked', 'false')
    await second.user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'))
    second.unmount()
    await show(TASK, undefined, drafts)
    expect(screen.getByRole('status')).toHaveTextContent('No changes')
  })

  async function typeInOther(user: ReturnType<typeof userEvent.setup>, text: string) {
    const other = screen.getByRole('textbox', { name: 'Other members' })
    await user.clear(other)
    await user.click(other)
    await user.paste(text)
  }

  it('Ctrl+S commits a JSON field that still has focus, and writes its text', async () => {
    const { user, calls } = await show(TASK)
    await typeInOther(user, '{"x_new": true}')
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(JSON.parse(calls[0].writes[0].text)).toMatchObject({ id: TASK.id, x_new: true })
  })

  it('Ctrl+S refuses JSON that does not parse, with its line and column, and writes nothing', async () => {
    const { user, calls } = await show(TASK)
    await typeInOther(user, '{"x_new": ')
    await user.keyboard('{Control>}s{/Control}')
    expect(await screen.findByRole('alert')).toHaveTextContent(/line 1, column \d+/)
    expect(calls).toHaveLength(0)
  })

  it('makes the fields read-only and says "Saving…" while a save is in flight', async () => {
    const { user, memory } = await show(TASK)
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const original = memory.applyChange.bind(memory)
    memory.applyChange = async (change) => {
      await gate
      return original(change)
    }
    await user.click(screen.getByRole('switch', { name: 'claimable' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saving…'))
    expect(screen.getByRole('textbox', { name: 'type' })).toBeDisabled()
    expect(screen.getByRole('switch', { name: 'claimable' })).toBeDisabled()
    release()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'))
    expect(screen.getByRole('textbox', { name: 'type' })).toBeEnabled()
  })
})
