import type { ReactNode } from 'react'
import { Code, DataList, Heading, Table, Text } from '@radix-ui/themes'
import { plainValue } from '@/canvas/fieldValues'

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

/**
 * A label and its value per row. A row with a `hint` leads with a human label and shows the JSON key (`hint`) small and
 * monospaced beside it.
 */
export function FieldList({ rows }: { rows: { label: string; hint?: string; value: ReactNode }[] }) {
  return (
    <DataList.Root size="2" className="gap-2">
      {rows.map(({ label, hint, value }) => (
        <DataList.Item key={hint ?? label} align="baseline">
          <DataList.Label minWidth="88px">
            <span className="flex flex-col">
              <Text size="1" color="gray">
                {label}
              </Text>
              {hint !== undefined && (
                <Code variant="ghost" size="1" color="gray" className="opacity-80">
                  {hint}
                </Code>
              )}
            </span>
          </DataList.Label>
          <DataList.Value className="min-w-0 [overflow-wrap:anywhere] [&_code]:text-(length:--font-size-1) [&_code]:text-(--gray-12)">
            {value}
          </DataList.Value>
        </DataList.Item>
      ))}
    </DataList.Root>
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
            value: (
              <Code variant="ghost" size="1" className="[overflow-wrap:anywhere]">
                {json}
              </Code>
            ),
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
            <Table.Cell className="[overflow-wrap:anywhere]">
              <Code variant="ghost">{key}</Code>
            </Table.Cell>
            <Table.Cell className="[overflow-wrap:anywhere]">
              <Code variant="ghost">{plainValue(mapping[key])}</Code>
            </Table.Cell>
          </Table.Row>
        ))}
      </Table.Body>
    </Table.Root>
  )
}
