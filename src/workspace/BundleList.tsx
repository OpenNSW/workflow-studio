import { Badge, Callout, Code, Flex, Heading, Text } from '@radix-ui/themes'
import { ChevronRightIcon, ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { Artifact } from '@/domain/artifacts/types'
import type { Bundle, Workspace } from '@/domain/workspace'

const KIND_ORDER = ['workflow', 'task_template', 'subtask_template', 'generic_template', 'static_data', 'html_template']

/** Groups artifacts by kind: the known kinds first, in their usual order, then any other kind by name. */
function groupByKind(artifacts: Artifact[]): { kind: string; artifacts: Artifact[] }[] {
  const groups = new Map<string, Artifact[]>()
  for (const artifact of artifacts) {
    const list = groups.get(artifact.ref.kind) ?? []
    list.push(artifact)
    groups.set(artifact.ref.kind, list)
  }
  const rank = (kind: string): number => {
    const i = KIND_ORDER.indexOf(kind)
    return i === -1 ? KIND_ORDER.length : i
  }
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
    .map(([kind, list]) => ({ kind, artifacts: list }))
}

function ErrorLine({ message }: { message: string }) {
  return (
    <Callout.Root color="red" size="1" variant="surface">
      <Callout.Icon>
        <ExclamationTriangleIcon />
      </Callout.Icon>
      <Callout.Text>{message}</Callout.Text>
    </Callout.Root>
  )
}

function ArtifactItem({ artifact }: { artifact: Artifact }) {
  const { ref, rowPath, path, loadError, warnings } = artifact
  return (
    <li className="flex flex-col gap-1.5 border-t border-(--gray-a4) px-4 py-2.5 first:border-t-0">
      <Flex align="center" gap="2" wrap="wrap">
        <Code variant="ghost" size="2" weight="medium">
          {ref.id || rowPath || 'row without an id'}
        </Code>
        {ref.version !== '' && (
          <Badge color="gray" variant="soft" size="1">
            {`v${ref.version}`}
          </Badge>
        )}
      </Flex>
      {path !== '' && (
        <Text size="1" color="gray" className="break-all">
          {path}
        </Text>
      )}
      {warnings.map((w) => (
        <Text key={`${w.code}${w.pointer ?? ''}`} size="1" color="amber">
          {w.message}
        </Text>
      ))}
      {loadError && <ErrorLine message={loadError.message} />}
    </li>
  )
}

function BundleSection({ bundle, open }: { bundle: Bundle; open: boolean }) {
  const groups = groupByKind(bundle.artifacts)
  return (
    <details
      open={open}
      className="group overflow-hidden rounded-(--radius-3) border border-(--gray-a5) bg-(--color-panel-solid)"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 select-none hover:bg-(--gray-a2) [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="transition-transform group-open:rotate-90" />
        <Heading as="h2" size="3">
          {bundle.name}
        </Heading>
        <Badge color="gray" variant="soft" radius="full">
          {bundle.artifacts.length}
        </Badge>
      </summary>
      <div className="flex flex-col gap-4 border-t border-(--gray-a4) px-4 py-4">
        {bundle.manifestError && <ErrorLine message={bundle.manifestError.message} />}
        {groups.length === 0 && !bundle.manifestError && (
          <Text size="2" color="gray">
            This bundle has no artifacts yet.
          </Text>
        )}
        {groups.map(({ kind, artifacts }) => (
          <section key={kind} className="flex flex-col gap-2">
            <Heading as="h3" size="2" color="gray">
              {kind === '' ? 'invalid rows' : kind}{' '}
              <Badge color="gray" variant="soft" radius="full">
                {artifacts.length}
              </Badge>
            </Heading>
            <ul className="m-0 list-none overflow-hidden rounded-(--radius-2) border border-(--gray-a4) p-0">
              {artifacts.map((artifact) => (
                <ArtifactItem
                  key={`${artifact.path}\0${artifact.ref.id}\0${artifact.ref.version}`}
                  artifact={artifact}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </details>
  )
}

/**
 * Bundles, each with its artifacts grouped by kind. The selected bundle is expanded; with no selection a lone bundle
 * is.
 */
export function BundleList({
  workspace,
  selectedBundle = null,
}: {
  workspace: Workspace
  selectedBundle?: string | null
}) {
  if (workspace.bundles.length === 0) {
    return (
      <Text size="2" color="gray">
        This workspace has no bundles.
      </Text>
    )
  }
  const only = workspace.bundles.length === 1
  return (
    <div className="flex flex-col gap-3">
      {workspace.bundles.map((bundle) => (
        <BundleSection
          key={bundle.name}
          bundle={bundle}
          open={bundle.name === selectedBundle || (selectedBundle === null && only)}
        />
      ))}
    </div>
  )
}
