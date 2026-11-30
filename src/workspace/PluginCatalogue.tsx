import { useState } from 'react'
import { Badge, Button, Callout, Code, Flex, Heading, Link, Table, Text } from '@radix-ui/themes'
import { ExclamationTriangleIcon, InfoCircledIcon } from '@radix-ui/react-icons'
import type { ArtifactRef } from '@/domain/artifacts/types'
import { pluginUsage, type CatalogueEntry } from '@/domain/plugins/catalogue'
import type { Workspace } from '@/domain/workspace'
import { PathText } from '@/ui/PathText'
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
              <Table.ColumnHeaderCell>Field</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Type</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Details</Table.ColumnHeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((row, i) => {
              const when = row.schema.requiredWhen
              const needed = row.required
                ? 'required'
                : when
                  ? `required when ${when.input} is ${when.mapped ? 'mapped' : 'not mapped'}`
                  : null
              const constraints = constraintsOf(row.schema)
              return (
                <Table.Row key={i} className="align-top">
                  <Table.RowHeaderCell>
                    <span
                      className="font-mono [overflow-wrap:anywhere]"
                      style={{ paddingLeft: `${row.depth * 1.25}rem` }}
                    >
                      {row.name}
                    </span>
                  </Table.RowHeaderCell>
                  <Table.Cell>
                    <span className="flex flex-wrap items-center gap-1">
                      <Badge color="gray" variant="soft" size="1">
                        {row.schema.type ?? 'any'}
                      </Badge>
                      {needed !== null && (
                        <Badge color="indigo" variant="soft" size="1">
                          {needed}
                        </Badge>
                      )}
                    </span>
                  </Table.Cell>
                  <Table.Cell>
                    <span className="flex flex-col gap-1">
                      {row.schema.description !== undefined && <Text size="2">{row.schema.description}</Text>}
                      {constraints.length > 0 && (
                        <span className="flex flex-wrap gap-1">
                          {constraints.map((c) => (
                            <Badge key={c} color="gray" variant="outline" size="1" className="h-auto whitespace-normal">
                              {c}
                            </Badge>
                          ))}
                        </span>
                      )}
                      {row.schema.default !== undefined && (
                        <Text size="1" color="gray">
                          default <Code variant="ghost">{showJson(row.schema.default)}</Code>
                        </Text>
                      )}
                      {row.schema.prefill !== undefined && (
                        <Text size="1" color="gray">
                          prefill <Code variant="ghost">{showJson(row.schema.prefill)}</Code>
                        </Text>
                      )}
                    </span>
                  </Table.Cell>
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
export function PluginCatalogue({
  workspace,
  onReload,
  onOpenStep,
}: {
  workspace: Workspace
  onReload: () => Promise<void>
  /** Opens a step template's editor; without it a step id in the "no descriptor" list is plain text. */
  onOpenStep?: (ref: ArtifactRef) => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadedAt, setLoadedAt] = useState(() => new Date())
  const [error, setError] = useState<string | null>(null)
  const { entries, problems } = workspace.plugins
  const usage = pluginUsage(workspace)
  const chosen = entries.find((e) => e.descriptor.taskType === selected)

  async function reload() {
    setBusy(true)
    setError(null)
    try {
      await onReload()
      setLoadedAt(new Date())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Flex direction="column" gap="4">
      <Flex align="center" justify="end" gap="3">
        <Text size="1" color="gray">
          {`Loaded at ${loadedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: false })}`}
        </Text>
        <Button variant="soft" color="gray" loading={busy} onClick={() => void reload()}>
          Reload plugins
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

      <div className="grid items-start gap-4 md:grid-cols-[minmax(260px,1fr)_minmax(0,2fr)]">
        <ul
          aria-label="Plugins"
          className="m-0 flex list-none flex-col rounded-(--radius-3) border border-(--gray-a5) p-0"
        >
          {entries.map((entry) => {
            const { taskType, title, mode } = entry.descriptor
            const count = usage.steps.get(taskType)?.length ?? 0
            const pressed = selected === taskType
            return (
              <li
                key={taskType}
                className="flex flex-col gap-1 border-t border-(--gray-a4) px-4 py-2.5 first:border-t-0"
              >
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
                  <PathText path={entry.origin.path} />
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

        {chosen ? (
          <Details entry={chosen} />
        ) : (
          <Text size="2" color="gray">
            Choose a plugin to see its fields.
          </Text>
        )}
      </div>

      {usage.undescribed.length > 0 && (
        <Callout.Root color="amber" size="1">
          <Callout.Icon>
            <InfoCircledIcon />
          </Callout.Icon>
          <Text as="div" size="2" className="min-w-0">
            <div className="flex flex-col gap-1">
              <Text weight="medium">Task types without a descriptor</Text>
              <Text size="1">
                TNSW runs these steps, but the studio can’t check their properties until a descriptor is added to the
                workspace’s plugins folder.
              </Text>
              <ul aria-label="Task types without a descriptor" className="m-0 list-none p-0 text-sm">
                {usage.undescribed.map(({ taskType, steps }) => (
                  <li key={taskType}>
                    <Code variant="ghost">{taskType}</Code>:{' '}
                    {steps.map((step, i) => (
                      <span key={`${step.bundle}\0${step.id}\0${step.version}`}>
                        {i > 0 && ', '}
                        {onOpenStep === undefined ? (
                          step.id
                        ) : (
                          <Link asChild>
                            <button
                              type="button"
                              onClick={() => onOpenStep(step)}
                              className="cursor-pointer border-0 bg-transparent p-0"
                            >
                              {step.id}
                            </button>
                          </Link>
                        )}
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            </div>
          </Text>
        </Callout.Root>
      )}
    </Flex>
  )
}
