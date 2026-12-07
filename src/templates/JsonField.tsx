import { useFieldsLocked } from '@/ui/fieldLock'
import { useContext, useEffect, useRef, useState } from 'react'
import { Text, TextArea } from '@radix-ui/themes'
import { jsonEqual, parseJson, type JsonParseError, type JsonValue } from '@/domain/json/parse'
import { FieldCommitContext, type Refusal } from '@/ui/fieldCommitContext'

export interface JsonFieldProps {
  label: string
  /** The JSON pointer of what the field edits; a parse error is reported against it. */
  pointer: string
  value: JsonValue | undefined
  onChange: (value: JsonValue) => void
  onError: (error: JsonParseError | null) => void
  /** Also parses the text this many milliseconds after typing stops, so what follows the value sees it as it is typed. */
  liveMs?: number
  /** The most lines the box grows to. */
  maxRows?: number
}

const textOf = (value: JsonValue | undefined): string => (value === undefined ? '' : JSON.stringify(value, null, 2))

/**
 * A text area holding JSON. The text is parsed when the field loses focus, or when the editor saves while the field holds
 * text it hasn't committed (through `FieldCommitContext`): a value that parses goes to `onChange`, one that doesn't goes
 * to `onError` with its line and column and stays in the box. The text is kept while it parses to the value the field is
 * given. A field that unmounts clears its error, so an error never outlives the field it is about. With `liveMs`, the
 * text is also parsed once typing pauses.
 */
export function JsonField({ label, pointer, value, onChange, onError, liveMs, maxRows = 14 }: JsonFieldProps) {
  const locked = useFieldsLocked()
  const [text, setText] = useState(textOf(value))
  const [error, setError] = useState<JsonParseError | null>(null)
  const [seen, setSeen] = useState(value)
  // A parent that rebuilds an equal value on each render must not reset what is being typed.
  const unchanged = value === seen || (value !== undefined && seen !== undefined && jsonEqual(value, seen))
  if (!unchanged) {
    setSeen(value)
    const parsed = parseJson(text)
    const same = value === undefined ? text.trim() === '' : parsed.ok && jsonEqual(parsed.value, value)
    if (!same && error === null) setText(textOf(value))
  }

  function commit(): Refusal | null {
    if (text.trim() === '' && value === undefined) {
      setError(null)
      onError(null)
      return null
    }
    const parsed = parseJson(text)
    if (!parsed.ok) {
      setError(parsed.error)
      onError(parsed.error)
      return {
        message: `${pointer}: line ${parsed.error.line}, column ${parsed.error.column}: ${parsed.error.message}`,
      }
    }
    setError(null)
    onError(null)
    if (value === undefined || !jsonEqual(parsed.value, value)) onChange(parsed.value)
    return null
  }

  // The latest commit is what Ctrl/Cmd+S runs, whatever the text was when the field was focused.
  const commitContext = useContext(FieldCommitContext)
  const latest = useRef(commit)
  const clearError = useRef(onError)
  useEffect(() => {
    latest.current = commit
    clearError.current = onError
  })
  // The text is uncommitted when it doesn't parse to the value, however it is formatted.
  const pending = (() => {
    if (value === undefined) return text.trim() !== ''
    const parsed = parseJson(text)
    return !(parsed.ok && jsonEqual(parsed.value, value))
  })()
  useEffect(() => {
    if (!pending || commitContext === null) return undefined
    commitContext.register(() => latest.current(), error !== null)
    return () => commitContext.register(null)
  }, [pending, commitContext, error])
  useEffect(() => () => clearError.current(null), [])
  const stale = pending || error !== null
  useEffect(() => {
    if (liveMs === undefined || locked || !stale) return undefined
    const timer = setTimeout(() => void latest.current(), liveMs)
    return () => clearTimeout(timer)
  }, [text, liveMs, locked, stale])

  const messageId = `${pointer}-error`
  return (
    <div className="flex min-w-0 flex-col gap-1" data-pointer={pointer}>
      <TextArea
        aria-label={label}
        readOnly={locked}
        value={text}
        rows={Math.min(maxRows, Math.max(3, text.split('\n').length))}
        spellCheck={false}
        className="font-mono"
        aria-invalid={error !== null ? true : undefined}
        aria-describedby={error !== null ? messageId : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => void commit()}
      />
      {error !== null && (
        <Text id={messageId} size="1" color="red">
          {`line ${error.line}, column ${error.column}: ${error.message}`}
        </Text>
      )}
    </div>
  )
}
