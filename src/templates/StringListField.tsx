import { useFieldsLocked } from '@/ui/fieldLock'
import { Button, IconButton, Text } from '@radix-ui/themes'
import { ArrowDownIcon, ArrowUpIcon, Cross2Icon, PlusIcon } from '@radix-ui/react-icons'
import type { JsonValue } from '@/domain/json/parse'
import { CommitField } from '@/ui/CommitField'

export interface StringListFieldProps {
  label: string
  value: readonly JsonValue[]
  onChange: (value: JsonValue[]) => void
  /** Names the list's items on screen; defaults to the label. */
  title?: string
  /** Offers the move buttons. */
  movable?: boolean
}

/** A non-string item is shown as its JSON, so the author sees what is there before replacing it. */
const itemText = (item: JsonValue): string => (typeof item === 'string' ? item : JSON.stringify(item))

/**
 * An ordered list of strings: a group named `label` whose items are named "<label> <n>", with buttons to add, remove
 * and move items. Every change is passed to `onChange` as the whole list; an item that isn't a string stays as it was
 * until it is edited.
 */
export function StringListField({ label, value, onChange, title, movable = true }: StringListFieldProps) {
  const locked = useFieldsLocked()
  const items = value.map(itemText)
  const move = (from: number, to: number): void => {
    const next = [...value]
    next.splice(to, 0, ...next.splice(from, 1))
    onChange(next)
  }
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-2">
      {title !== undefined && (
        <Text size="2" weight="medium">
          {title}
        </Text>
      )}
      {items.length === 0 && (
        <Text size="1" color="gray">
          none
        </Text>
      )}
      {items.map((item, i) => (
        <div key={i} className="flex items-end gap-1">
          <div className="min-w-0 flex-1">
            <CommitField
              label={`${label} ${i + 1}`}
              hideLabel
              value={item}
              onCommit={(text) => {
                onChange(value.map((old, j) => (j === i ? text : old)))
                return null
              }}
            />
          </div>
          {movable && (
            <>
              <IconButton
                type="button"
                size="2"
                variant="ghost"
                color="gray"
                aria-label={`Move ${label} ${i + 1} up`}
                disabled={locked || i === 0}
                onClick={() => move(i, i - 1)}
              >
                <ArrowUpIcon />
              </IconButton>
              <IconButton
                type="button"
                size="2"
                variant="ghost"
                color="gray"
                aria-label={`Move ${label} ${i + 1} down`}
                disabled={locked || i === items.length - 1}
                onClick={() => move(i, i + 1)}
              >
                <ArrowDownIcon />
              </IconButton>
            </>
          )}
          <IconButton
            disabled={locked}
            type="button"
            size="2"
            variant="ghost"
            color="red"
            aria-label={`Remove ${label} ${i + 1}`}
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          >
            <Cross2Icon />
          </IconButton>
        </div>
      ))}
      <div>
        <Button
          disabled={locked}
          type="button"
          size="1"
          variant="soft"
          aria-label={`Add to ${label}`}
          onClick={() => onChange([...value, ''])}
        >
          <PlusIcon /> Add
        </Button>
      </div>
    </div>
  )
}
