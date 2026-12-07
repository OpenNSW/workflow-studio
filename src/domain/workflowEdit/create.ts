import type { ArtifactRef, WorkflowDefinition } from '@/domain/artifacts/types'
import { applyPrepared, prepareChain, type AppliedChange, type PrepareStep, type PreparedPart } from '@/domain/change'
import { prepareEditorMetaSave, type WorkflowEditorMeta } from '@/domain/editorMeta'
import { gateSave } from '@/domain/saveCheck'
import type { WorkspaceStore } from '@/domain/storage'
import { prepareCreateArtifacts, type Workspace } from '@/domain/workspace'

/** START `start` → END `end` by `e1`, with their positions and the pinned level. */
export function newWorkflowParts(
  id: string,
  level: 'macro' | 'task',
): { value: WorkflowDefinition; meta: WorkflowEditorMeta } {
  return {
    value: {
      id,
      nodes: [
        { id: 'start', type: 'START' },
        { id: 'end', type: 'END' },
      ],
      edges: [{ id: 'e1', source_id: 'start', target_id: 'end' }],
    },
    meta: {
      level,
      nodes: new Map([
        ['start', { x: 100, y: 100 }],
        ['end', { x: 340, y: 100 }],
      ]),
    },
  }
}

export interface NewWorkflowInput {
  bundle: string
  id: string
  level: 'macro' | 'task'
  /** Relative to the bundle. */
  path: string
}

export function defaultWorkflowPath(id: string): string {
  return `${id}/workflow.json`
}

/** Creates the workflow file and its manifest row, then writes its layout with the pinned level. */
export function createWorkflowSteps(input: NewWorkflowInput): PrepareStep[] {
  const { value, meta } = newWorkflowParts(input.id, input.level)
  const ref: ArtifactRef = { bundle: input.bundle, kind: 'workflow', id: input.id, version: '' }
  return [
    (ws) =>
      prepareCreateArtifacts(ws, [{ bundle: input.bundle, id: input.id, kind: 'workflow', path: input.path, value }]),
    (ws) => prepareEditorMetaSave(ws, ref, meta, null),
  ]
}

/** Creates a workflow in one change: its file, its manifest row and its layout. */
export async function createWorkflow(
  store: WorkspaceStore,
  ws: Workspace,
  input: NewWorkflowInput,
): Promise<{ parts: PreparedPart[]; applied: AppliedChange; ref: ArtifactRef }> {
  const parts = await prepareChain(ws, createWorkflowSteps(input))
  const path = `${input.bundle}/${input.path}`
  gateSave(parts, { pins: new Map([[path, input.level]]) })
  const applied = await applyPrepared(store, parts, `Add workflow ${input.id}`)
  return { parts, applied, ref: { bundle: input.bundle, kind: 'workflow', id: input.id, version: '' } }
}
