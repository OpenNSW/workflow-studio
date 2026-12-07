import { useFieldsLocked } from '@/ui/fieldLock'
import { useContext, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Text, TextField } from '@radix-ui/themes'
import { FieldCommitContext, type Refusal } from '@/ui/fieldCommitContext'

export type { Refusal }

export interface CommitFieldProps {
  label: string
  value: string
  /** Returns why the text was refused, or null when it was taken. */
  onCommit: (text: string) => Refusal | null
  /** The id of a `<datalist>` that suggests values. */
  listId?: string
  /** Leaves out the visible label; the field keeps it as its accessible name. */
  hideLabel?: boolean
  /** The JSON key the field edits, shown small beside the label. */
  caption?: string
  /** `data-*` attributes for the input, such as the marker a problems list uses to find its field. */
  inputProps?: { [name: `data-${string}`]: string }
  /** Shows the value but takes no input. */
  disabled?: boolean
  /** Marks the field as required for assistive technology. */
  required?: boolean
}

/**
 * A text field that commits on Enter or blur and reverts on Escape. A refusal keeps the draft and shows why. The draft
 * resets whenever `value` changes. Give it a key that doesn't contain the id of what it edits, so a rename keeps focus.
 */
export function CommitField({
  label,
  value,
  onCommit,
  listId,
  hideLabel = false,
  caption,
  inputProps,
  disabled = false,
  required = false,
}: CommitFieldProps) {
  const locked = useFieldsLocked()
  const [draft, setDraft] = useState(value)
  const [seen, setSeen] = useState(value)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const id = useId()
  const messageId = `${id}-message`
  const commitContext = useContext(FieldCommitContext)
  if (value !== seen) {
    setSeen(value)
    setDraft(value)
    setRefusal(null)
  }

  function commit(text: string = draft): Refusal | null {
    if (text === value) {
      setRefusal(null)
      return null
    }
    const refused = onCommit(text)
    setRefusal(refused)
    return refused
  }

  // The latest commit is what Ctrl/Cmd+S runs, whatever the draft was when the field was focused.
  const latest = useRef(commit)
  useEffect(() => {
    latest.current = commit
  })
  const changed = draft !== value
  useEffect(() => {
    if (!changed || commitContext === null) return undefined
    commitContext.register(() => latest.current(), refusal !== null)
    return () => commitContext.register(null)
  }, [changed, commitContext, refusal])

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setDraft(value)
      setRefusal(null)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {!hideLabel && (
        <div className="flex items-baseline gap-2">
          <Text as="label" size="1" weight="medium" color="gray" htmlFor={id}>
            {label}
          </Text>
          {caption !== undefined && (
            <Text size="1" color="gray" className="font-mono opacity-70" aria-hidden="true">
              {caption}
            </Text>
          )}
        </div>
      )}
      <TextField.Root
        id={id}
        size="2"
        value={draft}
        disabled={disabled}
        readOnly={locked}
        list={listId}
        aria-label={hideLabel ? label : undefined}
        {...inputProps}
        spellCheck={false}
        autoComplete="off"
        aria-required={required ? true : undefined}
        aria-invalid={refusal !== null ? true : undefined}
        aria-describedby={refusal !== null ? messageId : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => commit()}
        onKeyDown={onKeyDown}
      />
      {refusal !== null && (
        <Text id={messageId} size="1" color="red">
          {refusal.message}
        </Text>
      )}
    </div>
  )
}
