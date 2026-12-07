import type { ReactNode } from 'react'
import { Badge, Button } from '@radix-ui/themes'

export interface EditToolbarProps {
  canUndo: boolean
  canRedo: boolean
  dirty: boolean
  /** Save is available: there are edits, or a field holds a draft that Save commits first. */
  canSave?: boolean
  saving: boolean
  justSaved: boolean
  /** How many problems the last save check blocked on. */
  problemCount?: number
  onUndo: () => void
  onRedo: () => void
  onSave: () => void
  /** The problem count, beside the save status. */
  problems?: ReactNode
}

function status(p: Pick<EditToolbarProps, 'dirty' | 'saving' | 'justSaved' | 'problemCount'>) {
  if (p.saving) return { text: 'Saving…', color: 'gray' as const }
  if (p.dirty) {
    const n = p.problemCount ?? 0
    const blocked = n > 0 ? ` · Can’t save: ${n} ${n === 1 ? 'problem' : 'problems'}` : ''
    return { text: `Unsaved changes ●${blocked}`, color: n > 0 ? ('red' as const) : ('amber' as const) }
  }
  if (p.justSaved) return { text: 'Saved', color: 'green' as const }
  return null
}

/** Undo, redo and save, with the state of the edits beside them. */
export function EditToolbar({
  canUndo,
  canRedo,
  dirty,
  canSave = dirty,
  saving,
  justSaved,
  problemCount,
  onUndo,
  onRedo,
  onSave,
  problems,
}: EditToolbarProps) {
  const shown = status({ dirty, saving, justSaved, problemCount })
  return (
    <div
      role="toolbar"
      aria-label="Workflow editing"
      className="flex items-center gap-2 border-b border-(--gray-a5) bg-(--color-panel-solid) px-4 py-2"
    >
      <Button size="2" variant="soft" color="gray" disabled={!canUndo} onClick={onUndo} title="Undo (Ctrl+Z)">
        Undo
      </Button>
      <Button size="2" variant="soft" color="gray" disabled={!canRedo} onClick={onRedo} title="Redo (Ctrl+Shift+Z)">
        Redo
      </Button>
      <Button size="2" disabled={!canSave || saving} loading={saving} onClick={onSave} title="Save (Ctrl+S)">
        Save
      </Button>
      <span role="status" className="ml-2 flex items-center">
        {shown !== null && (
          <Badge color={shown.color} variant="soft" size="2">
            {shown.text}
          </Badge>
        )}
      </span>
      {problems !== undefined && <span className="ml-auto">{problems}</span>}
    </div>
  )
}
