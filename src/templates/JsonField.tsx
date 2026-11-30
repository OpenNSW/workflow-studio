import { useState } from 'react'
import { Text, TextArea } from '@radix-ui/themes'
import { jsonEqual, parseJson, type JsonParseError, type JsonValue } from '@/domain/json/parse'

export interface JsonFieldProps {
  label: string
  /** The JSON pointer of what the field edits; a parse error is reported against it. */
  pointer: string
  value: JsonValue | undefined
  onChange: (value: JsonValue) => void
  onError: (error: JsonParseError | null) => void
}

const textOf = (value: JsonValue | undefined): string => (value === undefined ? '' : JSON.stringify(value, null, 2))

/**
 * A text area holding JSON. The text is parsed when the field loses focus: a value that parses goes to `onChange`, one
 * that doesn't goes to `onError` with its line and column and stays in the box. The text is kept while it parses to the
 * value the field is given.
 */
export function JsonField({ label, pointer, value, onChange, onError }: JsonFieldProps) {
  const [text, setText] = useState(textOf(value))
  const [error, setError] = useState<JsonParseError | null>(null)
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    const parsed = parseJson(text)
    const same = value === undefined ? text.trim() === '' : parsed.ok && jsonEqual(parsed.value, value)
    if (!same && error === null) setText(textOf(value))
  }

  function commit(): void {
    if (text.trim() === '' && value === undefined) {
      setError(null)
      onError(null)
      return
    }
    const parsed = parseJson(text)
    if (!parsed.ok) {
      setError(parsed.error)
      onError(parsed.error)
      return
    }
    setError(null)
    onError(null)
    if (value === undefined || !jsonEqual(parsed.value, value)) onChange(parsed.value)
  }

  const messageId = `${pointer}-error`
  return (
    <div className="flex min-w-0 flex-col gap-1" data-pointer={pointer}>
      <TextArea
        aria-label={label}
        value={text}
        rows={Math.min(14, Math.max(3, text.split('\n').length))}
        spellCheck={false}
        className="font-mono"
        aria-invalid={error !== null ? true : undefined}
        aria-describedby={error !== null ? messageId : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
      />
      {error !== null && (
        <Text id={messageId} size="1" color="red">
          {`line ${error.line}, column ${error.column}: ${error.message}`}
        </Text>
      )}
    </div>
  )
}
