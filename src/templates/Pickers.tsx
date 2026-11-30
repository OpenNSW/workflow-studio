import { useId } from 'react'
import { CommitField, type Refusal } from '@/ui/CommitField'
import { Labelled } from '@/templates/Labelled'

export interface PickerFieldProps {
  /** The JSON key; it is the field's accessible name. */
  name: string
  /** The JSON pointer of what the field edits; it is written on the input as `data-pointer`. */
  pointer: string
  /** The human title shown above the field. */
  title: string
  value: string
  /** What the field suggests; any text is still allowed. */
  options: readonly string[]
  onCommit: (text: string) => Refusal | null
  hint?: string
  required?: boolean
}

/** A text field whose `<datalist>` suggests values. */
export function PickerField({ name, pointer, title, value, options, onCommit, hint, required }: PickerFieldProps) {
  const listId = useId()
  return (
    <Labelled title={title} name={name} hint={hint}>
      <CommitField
        label={name}
        hideLabel
        value={value}
        listId={listId}
        onCommit={onCommit}
        required={required}
        inputProps={{ 'data-pointer': pointer }}
      />
      <datalist id={listId}>
        {options.map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
    </Labelled>
  )
}

export interface TextRowProps {
  name: string
  /** The JSON pointer of what the field edits; it is written on the input as `data-pointer`. */
  pointer: string
  title: string
  value: string
  onCommit: (text: string) => Refusal | null
  hint?: string
  required?: boolean
}

/** A text field with a human title and its JSON key. */
export function TextRow({ name, pointer, title, value, onCommit, hint, required }: TextRowProps) {
  return (
    <Labelled title={title} name={name} hint={hint}>
      <CommitField
        label={name}
        hideLabel
        value={value}
        onCommit={onCommit}
        required={required}
        inputProps={{ 'data-pointer': pointer }}
      />
    </Labelled>
  )
}
