import { useState, type FormEvent } from 'react'
import { Button, IconButton, Table, Text, TextField } from '@radix-ui/themes'
import { ArrowDownIcon, ArrowUpIcon, Cross2Icon } from '@radix-ui/react-icons'
import {
  mappingRows,
  setMapping,
  type EditRefusal,
  type MappingMember,
  type MappingRow,
} from '@/domain/workflowEdit/ops'
import type { EditorState } from '@/domain/workflowEdit/state'
import type { GraphNode } from '@/canvas/graph/workflowGraph'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { MappingTable as ReadOnlyMappingTable } from '@/canvas/inspectorParts'
import { CommitField } from '@/ui/CommitField'

const TITLES: Record<MappingMember, { title: string; noun: string }> = {
  input_mapping: { title: 'Input mapping', noun: 'input' },
  output_mapping: { title: 'Output mapping', noun: 'output' },
}

/** The node's rows as the editor holds them now, so an edit never rebuilds a mapping from a stale render. */
function currentRows(node: GraphNode, member: MappingMember, state: EditorState): MappingRow[] {
  const entry = state.definition.nodes[node.index]
  const rows = entry === undefined ? [] : mappingRows(entry, member)
  return Array.isArray(rows) ? rows : []
}

function NewRow({ onAdd, noun }: { onAdd: (row: MappingRow) => EditRefusal | null; noun: string }) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const [refusal, setRefusal] = useState<EditRefusal | null>(null)
  const messageId = `new-${noun}-mapping-message`

  function submit(event: FormEvent): void {
    event.preventDefault()
    const result = onAdd({ key, value })
    setRefusal(result)
    if (result === null) {
      setKey('')
      setValue('')
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1">
      <div className="flex gap-2">
        <TextField.Root
          className="min-w-0 flex-1"
          size="1"
          aria-label={`New ${noun} mapping key`}
          placeholder="key"
          value={key}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={refusal !== null ? true : undefined}
          aria-describedby={refusal !== null ? messageId : undefined}
          onChange={(e) => {
            setKey(e.target.value)
            setRefusal(null)
          }}
        />
        <TextField.Root
          className="min-w-0 flex-1"
          size="1"
          aria-label={`New ${noun} mapping value`}
          placeholder="value"
          value={value}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="submit" size="1" variant="soft" aria-label={`Add ${noun} mapping row`}>
          Add
        </Button>
      </div>
      {refusal !== null && (
        <Text id={messageId} size="1" color="red">
          {refusal.message}
        </Text>
      )}
    </form>
  )
}

/**
 * A mapping as rows of raw key and value, with the order of the rows kept: add, edit, remove and reorder. A mapping
 * whose values aren't all strings is shown read-only.
 */
export function MappingTable({
  node,
  member,
  edit,
}: {
  node: GraphNode
  member: MappingMember
  edit: InspectorEditApi
}) {
  const { title, noun } = TITLES[member]
  const rows = mappingRows(node.node, member)
  if ('notEditable' in rows) {
    const mapping = node.node[member]
    return (
      <div className="flex flex-col gap-2">
        <Text size="1" color="gray">
          Not editable: {rows.notEditable}
        </Text>
        {typeof mapping === 'object' && mapping !== null && !Array.isArray(mapping) && (
          <ReadOnlyMappingTable title={title} mapping={mapping as Record<string, unknown>} />
        )}
      </div>
    )
  }

  const change = (next: (rows: MappingRow[]) => MappingRow[]) =>
    edit.apply((s) => setMapping(s, node.index, member, next(currentRows(node, member, s))))

  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <Text size="2" weight="medium" color="gray">
        {title}
      </Text>
      {rows.length > 0 && (
        <Table.Root size="1" variant="surface">
          <caption className="sr-only">{title}</caption>
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeaderCell>Key</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Source</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((row, i) => (
              <Table.Row key={i}>
                <Table.Cell>
                  <CommitField
                    key={`node:${node.index}:${member}:${i}:key`}
                    hideLabel
                    label={`${title} row ${i + 1} key`}
                    value={row.key}
                    onCommit={(text) => change((all) => all.map((r, j) => (j === i ? { ...r, key: text } : r)))}
                  />
                  <Mirror>{row.key}</Mirror>
                </Table.Cell>
                <Table.Cell>
                  <CommitField
                    key={`node:${node.index}:${member}:${i}:value`}
                    hideLabel
                    label={`${title} row ${i + 1} value`}
                    value={row.value}
                    onCommit={(text) => change((all) => all.map((r, j) => (j === i ? { ...r, value: text } : r)))}
                  />
                  <Mirror>{row.value}</Mirror>
                  <div className="mt-1 flex">
                    <IconButton
                      size="1"
                      variant="ghost"
                      aria-label={`Move row ${i + 1} up`}
                      disabled={i === 0}
                      onClick={() => change((all) => swap(all, i, i - 1))}
                    >
                      <ArrowUpIcon />
                    </IconButton>
                    <IconButton
                      size="1"
                      variant="ghost"
                      aria-label={`Move row ${i + 1} down`}
                      disabled={i === rows.length - 1}
                      onClick={() => change((all) => swap(all, i, i + 1))}
                    >
                      <ArrowDownIcon />
                    </IconButton>
                    <IconButton
                      size="1"
                      variant="ghost"
                      color="red"
                      aria-label={`Remove row ${i + 1}`}
                      onClick={() => change((all) => all.filter((_, j) => j !== i))}
                    >
                      <Cross2Icon />
                    </IconButton>
                  </div>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      )}
      <NewRow key={`${node.index}:${member}`} noun={noun} onAdd={(row) => change((all) => [...all, row])} />
    </section>
  )
}

/** `rows` with the rows at `a` and `b` exchanged. */
function swap(rows: MappingRow[], a: number, b: number): MappingRow[] {
  return rows.map((r, j) => (j === a ? rows[b] : j === b ? rows[a] : r))
}

/**
 * TODO(#21): have #2's tests read input values, then drop this hidden copy.
 * The cell's value as text, which the input beside it doesn't give: the browser's find-in-page and a copy of the table
 * read text, not input values. Screen readers read the input.
 */
function Mirror({ children }: { children: string }) {
  return (
    <span className="sr-only" aria-hidden="true">
      {children}
    </span>
  )
}
