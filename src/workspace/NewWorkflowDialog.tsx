import { useState, type FormEvent } from 'react'
import { Button, Callout, Dialog, Flex, Text, TextField } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { mergeWritten } from '@/domain/change'
import type { WorkspaceStore } from '@/domain/storage'
import type { Workspace } from '@/domain/workspace'
import { createWorkflow, defaultWorkflowPath } from '@/domain/workflowEdit/create'
import { creatableBundles } from '@/workspace/creatableBundles'

/** A workflow the dialog created: its ref, and how to bring what was written into the workspace the app holds. */
export interface CreatedWorkflow {
  ref: ArtifactRef
  merge: (current: Workspace) => Workspace
}

export interface NewWorkflowDialogProps {
  workspace: Workspace
  store: WorkspaceStore
  /** The bundle the form starts with, when it can hold a workflow. */
  defaultBundle: string | null
  onClose: () => void
  onCreated: (created: CreatedWorkflow) => void
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <Flex direction="column" gap="1">
      <Text as="label" htmlFor={id} size="2" weight="medium">
        {label}
      </Text>
      {children}
      {hint && (
        <Text size="1" color="gray">
          {hint}
        </Text>
      )}
    </Flex>
  )
}

/** A form that creates a workflow: its bundle, id, level and path. The level is pinned in its layout file. */
export function NewWorkflowDialog({ workspace, store, defaultBundle, onClose, onCreated }: NewWorkflowDialogProps) {
  const bundles = creatableBundles(workspace)
  const [bundle, setBundle] = useState(
    defaultBundle !== null && bundles.includes(defaultBundle) ? defaultBundle : (bundles[0] ?? ''),
  )
  const [id, setId] = useState('')
  const [level, setLevel] = useState<'macro' | 'task'>('macro')
  const [path, setPath] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const shownPath = path ?? defaultWorkflowPath(id.trim())

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { parts, applied, ref } = await createWorkflow(store, workspace, {
        bundle,
        id: id.trim(),
        level,
        path: shownPath.trim(),
      })
      onCreated({ ref, merge: (current) => mergeWritten(current, parts, applied) })
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Content maxWidth="480px">
        <Dialog.Title>New workflow</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="4">
          It starts with a START node joined to an END node. Its level is saved in its layout file.
        </Dialog.Description>
        <form onSubmit={(e) => void submit(e)}>
          <Flex direction="column" gap="4">
            <Field id="new-workflow-bundle" label="Bundle">
              <select
                id="new-workflow-bundle"
                value={bundle}
                onChange={(e) => setBundle(e.target.value)}
                className="h-8 rounded-(--radius-2) border border-(--gray-7) bg-(--color-surface) px-2 text-(length:--font-size-2)"
              >
                {bundles.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="new-workflow-id" label="Workflow id">
              <TextField.Root
                id="new-workflow-id"
                value={id}
                onChange={(e) => setId(e.target.value)}
                spellCheck={false}
                autoComplete="off"
              />
            </Field>
            <Flex direction="column" gap="1" role="radiogroup" aria-label="Level">
              <Text size="2" weight="medium">
                Level
              </Text>
              <Flex gap="4">
                {(['macro', 'task'] as const).map((value) => (
                  <Text as="label" key={value} size="2">
                    <Flex gap="2" align="center">
                      <input
                        type="radio"
                        name="new-workflow-level"
                        checked={level === value}
                        onChange={() => setLevel(value)}
                      />
                      {value === 'macro' ? 'Macro' : 'Task'}
                    </Flex>
                  </Text>
                ))}
              </Flex>
              <Text size="1" color="gray">
                A macro workflow starts task templates. A task workflow runs the steps of one task template.
              </Text>
            </Flex>
            <Field id="new-workflow-path" label="Path" hint="Relative to the bundle.">
              <TextField.Root
                id="new-workflow-path"
                value={shownPath}
                onChange={(e) => setPath(e.target.value)}
                spellCheck={false}
                autoComplete="off"
              />
            </Field>
            {error !== null && (
              <Callout.Root color="red" size="1" role="alert">
                <Callout.Icon>
                  <ExclamationTriangleIcon />
                </Callout.Icon>
                <Callout.Text>{error}</Callout.Text>
              </Callout.Root>
            )}
            <Flex gap="3" justify="end">
              <Button type="button" variant="soft" color="gray" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={busy} disabled={id.trim() === '' || bundle === ''}>
                Create
              </Button>
            </Flex>
          </Flex>
        </form>
      </Dialog.Content>
    </Dialog.Root>
  )
}
