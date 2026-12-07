import { useState } from 'react'
import { Badge, Button, Callout, Code, Flex, Heading, Table, Text } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import { pluginUsage, type CatalogueEntry } from '@/domain/plugins/catalogue'
import type { Workspace } from '@/domain/workspace'
import { constraintsOf, schemaRows, showJson } from '@/workspace/pluginRows'

function originText(entry: CatalogueEntry): string {
  if (entry.origin.kind === 'builtin') return 'built-in'
  return entry.origin.overridesBuiltin ? 'overrides built-in' : 'workspace'
}

function plural(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`
}

function Details({ entry }: { entry: CatalogueEntry }) {
  const { descriptor } = entry
  const rows = schemaRows(descriptor.properties)
  return (
    <section
      aria-label={`${descriptor.title} details`}
      className="flex flex-col gap-3 rounded-(--radius-3) border border-(--gray-a5) p-4"
    >
      <Heading as="h3" size="3">
        {descriptor.title}
      </Heading>
      {descriptor.description !== '' && <Text size="2">{descriptor.description}</Text>}
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-(--gray-11)">Source</dt>
        <dd>
          <Code variant="ghost">{descriptor.source}</Code>
        </dd>
        <dt className="text-(--gray-11)">Format</dt>
        <dd>{`${descriptor.version.major}.${descriptor.version.minor}`}</dd>
        <dt className="text-(--gray-11)">Mode</dt>
        <dd>{descriptor.mode ?? 'unknown'}</dd>
        <dt className="text-(--gray-11)">States</dt>
        <dd>{descriptor.states.length === 0 ? 'none set' : descriptor.states.join(', ')}</dd>
        <dt className="text-(--gray-11)">Output namespace</dt>
        <dd>{descriptor.outputNamespace ?? 'not checked'}</dd>
        <dt className="text-(--gray-11)">Invalid properties</dt>
        <dd>{descriptor.propertiesInvalid === 'parks' ? 'park the step' : 'are ignored'}</dd>
      </dl>

      <Heading as="h4" size="2">
        Fields
      </Heading>
      {rows.length === 0 ? (
        <Text size="2" color="gray">
          No fields.
        </Text>
      ) : (
        <Table.Root size="1" variant="surface">
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeaderCell>Name</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Type</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Needed</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Default</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Prefill</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Constraints</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Description</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((row, i) => {
              const when = row.schema.requiredWhen
              return (
                <Table.Row key={i}>
                  <Table.RowHeaderCell>
                    <span style={{ paddingLeft: `${row.depth * 1.25}rem` }}>{row.name}</span>
                  </Table.RowHeaderCell>
                  <Table.Cell>{row.schema.type ?? 'any'}</Table.Cell>
                  <Table.Cell>
                    {row.required
                      ? 'required'
                      : when
                        ? `required when ${when.input} is ${when.mapped ? 'mapped' : 'not mapped'}`
                        : ''}
                  </Table.Cell>
                  <Table.Cell>{row.schema.default === undefined ? '' : showJson(row.schema.default)}</Table.Cell>
                  <Table.Cell>{row.schema.prefill === undefined ? '' : showJson(row.schema.prefill)}</Table.Cell>
                  <Table.Cell>{constraintsOf(row.schema).join('; ')}</Table.Cell>
                  <Table.Cell>{row.schema.description ?? ''}</Table.Cell>
                </Table.Row>
              )
            })}
          </Table.Body>
        </Table.Root>
      )}

      <Heading as="h4" size="2">
        Inputs
      </Heading>
      {descriptor.inputs.length === 0 ? (
        <Text size="2" color="gray">
          None reserved.
        </Text>
      ) : (
        <ul aria-label="Inputs" className="m-0 list-none p-0 text-sm">
          {descriptor.inputs.map((input) => (
            <li key={input.name}>
              <Code variant="ghost">{input.name}</Code>
              {input.required ? ' (required)' : ''}: {input.description}
            </li>
          ))}
        </ul>
      )}

      <Heading as="h4" size="2">
        Outputs
      </Heading>
      {descriptor.outputs.length === 0 ? (
        <Text size="2" color="gray">
          Nothing written.
        </Text>
      ) : (
        <ul aria-label="Outputs" className="m-0 list-none p-0 text-sm">
          {descriptor.outputs.map((output) => (
            <li key={output.name}>
              <Code variant="ghost">{output.name === '' ? '(the whole value)' : output.name}</Code>:{' '}
              {output.description}
            </li>
          ))}
        </ul>
      )}

      {entry.warnings.length > 0 && (
        <>
          <Heading as="h4" size="2">
            Warnings
          </Heading>
          <ul aria-label="Warnings" className="m-0 list-none p-0 text-sm">
            {entry.warnings.map((w, i) => (
              <li key={i}>
                <Code variant="ghost">{w.pointer}</Code>: {w.message}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

/** Every plugin the workspace knows, where its descriptor came from, and the task types that have none. */
export function PluginCatalogue({ workspace, onReload }: { workspace: Workspace; onReload: () => Promise<void> }) {
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { entries, problems } = workspace.plugins
  const usage = pluginUsage(workspace)
  const chosen = entries.find((e) => e.descriptor.taskType === selected)

  async function reload() {
    setBusy(true)
    setError(null)
    try {
      await onReload()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Flex direction="column" gap="4">
      <Flex>
        <Button variant="soft" color="gray" loading={busy} onClick={() => void reload()}>
          Reload descriptors
        </Button>
      </Flex>
      {error && (
        <Callout.Root color="red" size="1" role="alert">
          <Callout.Icon>
            <ExclamationTriangleIcon />
          </Callout.Icon>
          <Callout.Text>{error}</Callout.Text>
        </Callout.Root>
      )}

      {problems.length > 0 && (
        <Flex direction="column" gap="1">
          <Heading as="h3" size="2">
            Load problems
          </Heading>
          <ul aria-label="Load problems" className="m-0 list-none p-0 text-sm">
            {problems.map((p, i) => (
              <li key={i}>
                <Code variant="ghost">{p.path}</Code>: {p.message}
                {p.line !== undefined ? ` (line ${p.line})` : ''}
              </li>
            ))}
          </ul>
        </Flex>
      )}

      <ul
        aria-label="Plugins"
        className="m-0 flex list-none flex-col rounded-(--radius-3) border border-(--gray-a5) p-0"
      >
        {entries.map((entry) => {
          const { taskType, title, mode } = entry.descriptor
          const count = usage.steps.get(taskType)?.length ?? 0
          const pressed = selected === taskType
          return (
            <li key={taskType} className="flex flex-col gap-1 border-t border-(--gray-a4) px-4 py-2.5 first:border-t-0">
              <Flex align="center" gap="2" wrap="wrap">
                <button
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => setSelected(pressed ? null : taskType)}
                  className="cursor-pointer rounded-(--radius-2) border-0 bg-transparent px-1 py-0.5 text-left font-medium hover:bg-(--accent-a3)"
                >
                  {title}
                </button>
                <Code variant="ghost" size="2">
                  {taskType}
                </Code>
                <Badge color="gray" variant="soft" size="1">
                  {mode ?? 'unknown'}
                </Badge>
                <Badge color={entry.origin.kind === 'builtin' ? 'gray' : 'indigo'} variant="soft" size="1">
                  {originText(entry)}
                </Badge>
              </Flex>
              <Flex gap="3" wrap="wrap">
                <Text size="1" color="gray">
                  {entry.origin.path}
                </Text>
                <Text size="1" color="gray">
                  {plural(count, 'step template')}
                </Text>
                {entry.warnings.length > 0 && (
                  <Text size="1" color="amber">
                    {plural(entry.warnings.length, 'warning')}
                  </Text>
                )}
              </Flex>
            </li>
          )
        })}
      </ul>

      {chosen && <Details entry={chosen} />}

      {usage.undescribed.length > 0 && (
        <Flex direction="column" gap="1">
          <Heading as="h3" size="2">
            Task types without a descriptor
          </Heading>
          <ul aria-label="Task types without a descriptor" className="m-0 list-none p-0 text-sm">
            {usage.undescribed.map(({ taskType, steps }) => (
              <li key={taskType}>
                <Code variant="ghost">{taskType}</Code>: {steps.map((s) => s.id).join(', ')}
              </li>
            ))}
          </ul>
        </Flex>
      )}
    </Flex>
  )
}
