import { Callout } from '@radix-ui/themes'
import { ExclamationTriangleIcon } from '@radix-ui/react-icons'
import type { WorkspaceProblemItem, WorkspaceProblemSummary } from '@/domain/workspaceProblems'

const SHOWN = 8

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

function summaryText({ errors, warnings }: WorkspaceProblemSummary): string {
  const failed = errors > 0 ? `${plural(errors, 'artifact', 'artifacts')} failed to load` : null
  const warned = warnings > 0 ? plural(warnings, 'warning', 'warnings') : null
  return [failed, warned].filter((part) => part !== null).join(' · ')
}

function itemLabel(item: WorkspaceProblemItem): string {
  const { artifact } = item
  return artifact === null
    ? `${item.path} (manifest)`
    : `${item.path} (${artifact.ref.kind} ${artifact.ref.id || '(no id)'})`
}

function ItemButton({ item, onOpen }: { item: WorkspaceProblemItem; onOpen: (item: WorkspaceProblemItem) => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(item)}
        className={`flex w-full cursor-pointer items-center gap-2 rounded-(--radius-2) border-0 bg-transparent px-2 py-1 text-left font-mono text-(length:--font-size-1) [overflow-wrap:anywhere] hover:bg-(--accent-a3) ${
          item.severity === 'error' ? 'text-(--red-11)' : 'text-(--amber-11)'
        }`}
      >
        {itemLabel(item)}
      </button>
    </li>
  )
}

/**
 * What is wrong in the workspace, above the bundle list: how many artifacts failed to load and how many warnings there
 * are, and a button per file that opens it. Nothing is rendered when nothing is wrong.
 */
export function WorkspaceProblems({
  summary,
  onOpen,
}: {
  summary: WorkspaceProblemSummary
  onOpen: (item: WorkspaceProblemItem) => void
}) {
  if (summary.items.length === 0) return null
  const shown = summary.items.slice(0, SHOWN)
  const rest = summary.items.slice(SHOWN)
  return (
    <section aria-label="Problems in this workspace" className="flex flex-col gap-2">
      <Callout.Root color={summary.errors > 0 ? 'red' : 'amber'} size="1">
        <Callout.Icon>
          <ExclamationTriangleIcon />
        </Callout.Icon>
        <Callout.Text>{summaryText(summary)}</Callout.Text>
      </Callout.Root>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {shown.map((item) => (
          <ItemButton key={`${item.severity}\0${item.path}\0${item.text}`} item={item} onOpen={onOpen} />
        ))}
      </ul>
      {rest.length > 0 && (
        <details>
          <summary className="cursor-pointer text-(length:--font-size-1) text-(--gray-11)">{`Show ${rest.length} more`}</summary>
          <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
            {rest.map((item) => (
              <ItemButton key={`${item.severity}\0${item.path}\0${item.text}`} item={item} onOpen={onOpen} />
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
