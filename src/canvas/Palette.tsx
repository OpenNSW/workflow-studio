import { Button, Heading } from '@radix-ui/themes'
import type { PaletteEntry, PaletteGroup } from '@/domain/workflowEdit/palette'
import { PALETTE_MIME } from '@/canvas/WorkflowCanvas'

/**
 * What can be added to the workflow: node types, and the templates a node can start. Each entry is a button, so the
 * keyboard adds it, and draggable, so the pointer drops it where it should go. With `disabled`, no entry adds anything.
 */
export function Palette({
  groups,
  onAdd,
  disabled = false,
}: {
  groups: PaletteGroup[]
  onAdd: (entry: PaletteEntry) => void
  disabled?: boolean
}) {
  return (
    <section aria-label="Palette" className="flex flex-col gap-3 p-3">
      {groups.map((group) => (
        <div key={group.key} role="group" aria-label={group.title} className="flex flex-col gap-1.5">
          <Heading as="h3" size="1" color="gray">
            {group.title}
          </Heading>
          {group.entries.map((entry) => (
            <Button
              key={entry.key}
              variant="surface"
              color="gray"
              size="2"
              disabled={disabled}
              draggable={!disabled}
              aria-label={`Add ${entry.label}`}
              title={`Add ${entry.label}. Click, press Enter, or drag it onto the canvas.`}
              className="!justify-start"
              onClick={() => onAdd(entry)}
              onDragStart={(event) => {
                event.dataTransfer.setData(PALETTE_MIME, entry.key)
                event.dataTransfer.effectAllowed = 'copy'
              }}
            >
              <span className="truncate font-mono text-[12px]">{entry.label}</span>
            </Button>
          ))}
        </div>
      ))}
    </section>
  )
}
