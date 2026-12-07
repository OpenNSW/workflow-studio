// Helpers for #4's plugin-descriptor acceptance tests. Workspaces come from the fixtures under
// test/fixtures/acceptance/ (see each SOURCES.md); descriptors are written into the fixture's file map at
// `plugins/<TASK_TYPE>.json`, the location the design fixes.
import { expect } from 'vitest'
import type { Artifact, StepTemplate } from '@/domain/artifacts/types'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { BUILTIN_DESCRIPTOR_FILES } from '@/domain/plugins/builtin'

export const BUILTIN_TASK_TYPES = [
  'USER_INPUT',
  'EXTERNAL_REVIEW',
  'PAYMENT',
  'VALUE_WRITER',
  'REFID_GENERATOR',
  'AUTH_API_CALL',
  'API_CALL',
  'HTML_DOCUMENT_GENERATOR',
  'REMOTE_FILE_ARCHIVER',
  'NOTIFICATION',
] as const

/** `npqs/npqs_sample_draw/notify_decision.json` in workspace-npqs: an AUTH_API_CALL step. */
export const NOTIFY_DECISION = 'npqs/npqs_sample_draw/notify_decision.json'
export const NOTIFY_DECISION_ID = 'npqs-sample-draw--notify-decision'

/** The parsed text of a built-in descriptor file, `builtin/<TASK_TYPE>.json`. */
export function builtinDescriptor(taskType: string): Record<string, unknown> {
  const file = BUILTIN_DESCRIPTOR_FILES.find((f) => f.path === `builtin/${taskType}.json`)
  expect(file, `built-in descriptor builtin/${taskType}.json`).toBeDefined()
  return JSON.parse(file!.text) as Record<string, unknown>
}

/** A descriptor file's text, as an author would write it. */
export function descriptorText(descriptor: Record<string, unknown>): string {
  return JSON.stringify(descriptor, null, 2) + '\n'
}

/** A minimal valid `@1.0` descriptor for `taskType` with the given property schema. */
export function minimalDescriptor(
  taskType: string,
  properties: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schema: 'workflow-studio/plugin@1.0',
    taskType,
    title: `${taskType} title`,
    description: '',
    source: 'acceptance test',
    mode: 'sync',
    states: [],
    outputNamespace: 'optional',
    properties,
    ...extra,
  }
}

/** Adds a step template file to `bundle` and registers it in the bundle's manifest (appended row). */
export function addStep(
  files: Record<string, string>,
  bundle: string,
  rowPath: string,
  step: Record<string, unknown>,
): void {
  files[`${bundle}/${rowPath}`] = JSON.stringify(step, null, 2) + '\n'
  const manifestPath = `${bundle}/manifest.json`
  const manifest = JSON.parse(files[manifestPath]) as { artifacts: Record<string, unknown>[] }
  manifest.artifacts.push({ id: step.id, kind: 'subtask_template', version: '', path: rowPath })
  files[manifestPath] = JSON.stringify(manifest, null, 2) + '\n'
}

/** The loaded step template artifact with this id, and its model. */
export function stepOf(ws: Workspace, bundle: string, id: string): { artifact: Artifact; step: StepTemplate } {
  const artifact = findArtifact(ws, { bundle, kind: 'subtask_template', id })
  expect(artifact, `step ${bundle}/${id}`).toBeDefined()
  expect(artifact!.loadError, `load error of ${id}`).toBeNull()
  if (artifact!.model?.kind !== 'subtask_template') throw new Error(`${id} is not a loaded step template`)
  return { artifact: artifact!, step: artifact!.model.value }
}

/** Each step template loaded in the workspace. */
export function allSteps(ws: Workspace): { artifact: Artifact; step: StepTemplate }[] {
  const out: { artifact: Artifact; step: StepTemplate }[] = []
  for (const b of ws.bundles) {
    for (const a of b.artifacts)
      if (a.model?.kind === 'subtask_template') out.push({ artifact: a, step: a.model.value })
  }
  return out
}
