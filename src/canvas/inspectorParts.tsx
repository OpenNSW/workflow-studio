import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Badge, Button, Code, DataList, Heading, Table, Text } from '@radix-ui/themes'
import { plainValue } from '@/canvas/fieldValues'
import { breakable } from '@/ui/breakable'
import { setShowAllFields, useShowAllFields } from '@/ui/showAllFields'

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <Heading as="h3" size="2" color="gray">
        {title}
      </Heading>
      {children}
    </section>
  )
}

/** An identifier, path or expression: monospaced, and wrapping between its parts. */
export function Mono({ children }: { children: string }) {
  return (
    <Code variant="ghost" size="2" className="[overflow-wrap:break-word] text-(--gray-12)">
      {breakable(children)}
    </Code>
  )
}

/** A value as it is written: a string in monospace, anything else as one-line JSON in monospace. */
export function RawValue({ value }: { value: unknown }) {
  return <Mono>{plainValue(value)}</Mono>
}

/** A value from a fixed set, such as a task type or projector, as a small badge. */
export function EnumBadge({ value, title }: { value: unknown; title?: string }) {
  return (
    <Badge variant="soft" color="gray" size="1" title={title}>
      {plainValue(value)}
    </Badge>
  )
}

/** Identifiers in a row of small chips that wrap; a value that isn't a list is shown as it is written. */
export function Chips({ values, label }: { values: unknown; label?: string }) {
  if (!Array.isArray(values)) return <RawValue value={values} />
  if (values.length === 0) return <Text color="gray">none</Text>
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-wrap gap-1 p-0">
      {values.map((value: unknown, i) => (
        <li key={`${i}\0${plainValue(value)}`} className="min-w-0 max-w-full">
          <Badge
            variant="outline"
            color="gray"
            size="1"
            className="h-auto max-w-full font-mono! whitespace-normal [overflow-wrap:break-word]"
          >
            {breakable(plainValue(value))}
          </Badge>
        </li>
      ))}
    </ul>
  )
}

export interface FieldRow {
  label: string
  /** The JSON key the row shows; it is in the label's tooltip and its accessible text, not on screen. */
  hint?: string
  value: ReactNode
  /** An optional field the file leaves out: hidden until the viewer asks for every field. */
  unset?: boolean
  /** Attributes the row carries, such as the pointer of the member it shows. */
  attributes?: Record<string, string>
}

/**
 * A label and its value per row: the label above the value in a narrow panel, beside it in a wide one. A row's JSON key
 * (`hint`) is in the label's tooltip and read out after it. Rows for fields the file leaves out stay hidden until the
 * viewer turns on "Show all fields".
 */
export function FieldList({ rows }: { rows: FieldRow[] }) {
  const showAll = useShowAllFields()
  return (
    <DataList.Root size="2" orientation="vertical" className="studio-fields">
      {rows.map(({ label, hint, value, unset = false, attributes }) => (
        <DataList.Item key={hint ?? label} {...attributes} {...(unset ? { 'data-unset': '', hidden: !showAll } : {})}>
          <DataList.Label title={hint === undefined ? undefined : `${label} · JSON key: ${hint}`}>
            <span className="text-[13px] leading-5">
              {label}
              {hint !== undefined && (
                <>
                  {' '}
                  <span className="sr-only">{hint}</span>
                </>
              )}
            </span>
          </DataList.Label>
          <DataList.Value className="min-w-0 text-(length:--font-size-2) [overflow-wrap:break-word]">
            {value}
          </DataList.Value>
        </DataList.Item>
      ))}
    </DataList.Root>
  )
}

/** What an empty optional field reads when shown. */
export function NotSet() {
  return (
    <Text size="2" color="gray">
      not set
    </Text>
  )
}

/**
 * One object in a panel (a node, a template, a render config): its content, with a divider above any object that
 * follows, and at its foot a "Show all fields" toggle when it hides empty fields. Rows in nested objects belong to them.
 */
export function PanelObject({ label, children }: { label?: string; children: ReactNode }) {
  const root = useRef<HTMLElement>(null)
  const [hidden, setHidden] = useState(0)
  const showAll = useShowAllFields()
  // The rows are counted from the DOM, as nested components decide which of their fields are empty.
  useLayoutEffect(() => {
    const el = root.current
    if (el === null) return
    const count = () =>
      setHidden(
        [...el.querySelectorAll('[data-unset]')].filter((row) => row.closest('[data-panel-object]') === el).length,
      )
    count()
    const observer = new MutationObserver(count)
    observer.observe(el, { subtree: true, childList: true, attributeFilter: ['data-unset'] })
    return () => observer.disconnect()
  }, [])
  return (
    <section
      ref={root}
      aria-label={label}
      data-panel-object=""
      className="flex flex-col gap-4 [&+&]:border-t [&+&]:border-(--gray-a4) [&+&]:pt-5"
    >
      {children}
      {hidden > 0 && (
        <div>
          <Button
            type="button"
            size="1"
            variant="ghost"
            color="gray"
            aria-pressed={showAll}
            onClick={() => setShowAllFields(!showAll)}
          >
            {showAll ? 'Hide empty fields' : `Show all fields (${hidden} empty)`}
          </Button>
        </div>
      )}
    </section>
  )
}

/** Members the studio doesn't model, shown as written behind a closed disclosure. Nothing is rendered when there are none. */
export function OtherFields({ fields }: { fields: { key: string; json: string }[] }) {
  if (fields.length === 0) return null
  return (
    <details className="flex flex-col gap-2">
      <summary className="cursor-pointer text-(length:--font-size-2) font-medium text-(--gray-11)">
        Other fields
      </summary>
      <div className="mt-2">
        <FieldList
          rows={fields.map(({ key, json }) => ({
            label: key,
            value: <Mono>{json}</Mono>,
          }))}
        />
      </div>
    </details>
  )
}

/** A mapping's keys and values in file order. */
export function MappingTable({ title, mapping }: { title: string; mapping: Record<string, unknown> }) {
  return (
    <Table.Root size="1" variant="surface">
      <caption className="sr-only">{title}</caption>
      <Table.Header>
        <Table.Row>
          <Table.ColumnHeaderCell>{title}</Table.ColumnHeaderCell>
          <Table.ColumnHeaderCell>Source</Table.ColumnHeaderCell>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {Object.keys(mapping).map((key) => (
          <Table.Row key={key}>
            <Table.Cell className="[overflow-wrap:break-word]">
              <Mono>{key}</Mono>
            </Table.Cell>
            <Table.Cell className="[overflow-wrap:break-word]">
              <Mono>{plainValue(mapping[key])}</Mono>
            </Table.Cell>
          </Table.Row>
        ))}
      </Table.Body>
    </Table.Root>
  )
}
