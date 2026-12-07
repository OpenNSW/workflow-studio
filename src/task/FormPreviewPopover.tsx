import { useMemo } from 'react'
import { EyeOpenIcon } from '@radix-ui/react-icons'
import { Button, Popover, Text } from '@radix-ui/themes'
import { isJsonObject } from '@/domain/artifacts/parse'
import type { Artifact } from '@/domain/artifacts/types'
import { readFormTemplate } from '@/domain/render/form'
import { staticDataLookup } from '@/domain/render/staticData'
import type { Workspace } from '@/domain/workspace'
import { FormBoundary } from '@/templates/FormBoundary'

export interface FormPreviewPopoverProps {
  workspace: Workspace
  /** The form, a generic template whose shape is `form`. */
  artifact: Artifact
  /** Opens the form's own screen; without it the popover offers no way there. */
  onOpen?: () => void
}

function PreviewBody({ workspace, artifact }: Omit<FormPreviewPopoverProps, 'onOpen'>) {
  const staticData = useMemo(() => staticDataLookup(workspace, artifact.ref.bundle), [workspace, artifact.ref.bundle])
  const model = artifact.model
  const form = readFormTemplate(model?.kind === 'generic_template' ? model.value : null)
  if ('problem' in form) {
    return <Text size="2" color="red">{`This form can’t be previewed: ${form.problem}`}</Text>
  }
  return <FormBoundary schema={form.schema} uiSchema={form.uiSchema} readonly={false} staticData={staticData} />
}

/**
 * A "Preview form" button beside a link to a form, which draws the form in a popover as the trader would see it, without
 * leaving the screen. What is typed into it is never saved.
 */
export function FormPreviewPopover({ workspace, artifact, onOpen }: FormPreviewPopoverProps) {
  const { id } = artifact.ref
  const value = artifact.model?.kind === 'generic_template' ? artifact.model.value : null
  const title = isJsonObject(value) && typeof value.title === 'string' && value.title !== '' ? value.title : id
  return (
    <Popover.Root>
      <Popover.Trigger>
        <Button type="button" size="1" variant="soft" aria-label={`Preview form ${id}`}>
          <EyeOpenIcon aria-hidden="true" />
          Preview form
        </Button>
      </Popover.Trigger>
      <Popover.Content
        aria-label={`Preview of form ${id}`}
        // Beside the side panels the links sit in, in the room the window has left.
        side="left"
        align="center"
        collisionPadding={16}
        width="min(44rem, calc(100vw - 2rem))"
        maxHeight="min(80vh, var(--radix-popover-content-available-height))"
        className="overflow-auto"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Text size="2" weight="medium" className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {title}
            </Text>
            {onOpen && (
              <Popover.Close>
                <Button type="button" size="1" variant="soft" onClick={onOpen}>
                  Open form
                </Button>
              </Popover.Close>
            )}
          </div>
          <PreviewBody workspace={workspace} artifact={artifact} />
          <Text size="1" color="gray">
            What you type here stays in the preview and is never saved.
          </Text>
        </div>
      </Popover.Content>
    </Popover.Root>
  )
}
