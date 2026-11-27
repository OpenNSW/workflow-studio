import type { Artifact } from '@/domain/artifacts/types'
import type { ReferenceIndex } from '@/domain/references'

export type WorkflowGroupKey = 'macro' | 'task' | 'other'

export interface WorkflowRow {
  artifact: Artifact
  /** Ids of the task templates whose `/workflow_id` resolves to this workflow, in index order; `[]` outside the task group. */
  runBy: string[]
  /** Why the row is in "Other workflows"; null in the other groups and for load errors (the item already shows the error). */
  reason: string | null
}

export interface WorkflowGroup {
  key: WorkflowGroupKey
  title: 'Macro workflows' | 'Task workflows' | 'Other workflows'
  rows: WorkflowRow[]
}

const TITLES: Record<WorkflowGroupKey, WorkflowGroup['title']> = {
  macro: 'Macro workflows',
  task: 'Task workflows',
  other: 'Other workflows',
}
const ORDER: WorkflowGroupKey[] = ['macro', 'task', 'other']

function rowOf(artifact: Artifact, index: ReferenceIndex): { key: WorkflowGroupKey; row: WorkflowRow } {
  if (artifact.loadError || !artifact.model) return { key: 'other', row: { artifact, runBy: [], reason: null } }
  const { level, reasons } = index.levelOf(artifact.ref)
  switch (level) {
    case 'macro':
      return { key: 'macro', row: { artifact, runBy: [], reason: null } }
    case 'task': {
      const runBy = new Set<string>()
      for (const reference of index.incoming(artifact.ref)) {
        if (reference.pointer === '/workflow_id') runBy.add(reference.from.id)
      }
      return { key: 'task', row: { artifact, runBy: [...runBy], reason: null } }
    }
    case 'conflict':
      return {
        key: 'other',
        row: { artifact, runBy: [], reason: `Its level is ambiguous: ${reasons.join('; ')}` },
      }
    case 'unknown':
      return { key: 'other', row: { artifact, runBy: [], reason: "Its level can't be told from its links." } }
  }
}

/** Non-empty groups in the order macro, task, other; rows keep the order of `workflows` (manifest order). */
export function groupWorkflows(workflows: readonly Artifact[], index: ReferenceIndex): WorkflowGroup[] {
  const rows: Record<WorkflowGroupKey, WorkflowRow[]> = { macro: [], task: [], other: [] }
  for (const artifact of workflows) {
    const { key, row } = rowOf(artifact, index)
    rows[key].push(row)
  }
  return ORDER.filter((key) => rows[key].length > 0).map((key) => ({ key, title: TITLES[key], rows: rows[key] }))
}
