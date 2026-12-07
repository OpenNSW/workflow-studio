// A small workspace for the drill-down unit tests: bundle `b` holds a macro workflow, a task template with its
// task-level workflow, step and render config, and bundle `c` holds one workflow.
import { createMemoryStore, type MemoryStore } from '@/domain/memoryStore'
import { openWorkspace, type Workspace } from '@/domain/workspace'

type Row = { id: string; kind: string; path: string }

const MACRO = {
  id: 'macro',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'run', type: 'TASK', task_template_id: 'tt' },
    { id: 'lost', type: 'TASK', task_template_id: 'missing-template' },
    { id: 'same', type: 'SPLIT_TASK', task_template_id: 'sub', split_task: { mode: 'SAME_TEMPLATE' } },
    { id: 'lost-split', type: 'SPLIT_TASK', task_template_id: 'missing-flow', split_task: { mode: 'SAME_TEMPLATE' } },
    { id: 'various', type: 'SPLIT_TASK', split_task: { mode: 'DIFFERENT_TEMPLATES' } },
    { id: 'bare-split', type: 'SPLIT_TASK' },
    { id: 'gate', type: 'GATEWAY' },
  ],
  edges: [],
}

const TASK_FLOW = {
  id: 'task-wf',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'form', type: 'TASK', task_template_id: 'st' },
    { id: 'lost-step', type: 'TASK', task_template_id: 'missing-step' },
  ],
  edges: [],
}

const RENDER = {
  id: 'tt:render',
  title: 'Render',
  sections: { main: { templateId: 'tt:form', projector: 'FORM' } },
}

export const ROWS: Row[] = [
  { id: 'macro', kind: 'workflow', path: 'macro.json' },
  { id: 'tt', kind: 'task_template', path: 'tt.json' },
  { id: 'task-wf', kind: 'workflow', path: 'task_wf.json' },
  { id: 'st', kind: 'subtask_template', path: 'st.json' },
  { id: 'tt:render', kind: 'generic_template', path: 'render.json' },
  { id: 'tt:form', kind: 'generic_template', path: 'form.json' },
  { id: 'sub', kind: 'workflow', path: 'sub.json' },
]

/** The files of the workspace; a test edits them before opening it. */
export function taskFiles(): Record<string, string> {
  return {
    'b/manifest.json': JSON.stringify({ artifacts: ROWS.map((row) => ({ ...row, version: '' })) }),
    'b/macro.json': JSON.stringify(MACRO),
    'b/tt.json': JSON.stringify({
      id: 'tt',
      type: 'APPLICATION',
      claimable: true,
      read: { roles: ['officer'], other: 1 },
      workflow_id: 'task-wf',
      render_config_id: 'tt:render',
      extra: 'x',
    }),
    'b/task_wf.json': JSON.stringify(TASK_FLOW),
    'b/st.json': JSON.stringify({
      id: 'st',
      task_type: 'USER_INPUT',
      output_namespace: 'out',
      plugin_properties: { user_jsonforms_id: 'tt:form', stray: 1 },
    }),
    'b/render.json': JSON.stringify(RENDER),
    'b/form.json': JSON.stringify({ id: 'tt:form', schema: { type: 'object' } }),
    'b/sub.json': JSON.stringify({ id: 'sub', nodes: [{ id: 'start', type: 'START' }], edges: [] }),
    'c/manifest.json': JSON.stringify({ artifacts: [{ id: 'other', kind: 'workflow', version: '', path: 'o.json' }] }),
    'c/o.json': JSON.stringify({ id: 'other', nodes: [{ id: 'start', type: 'START' }], edges: [] }),
  }
}

export async function taskWorkspace(
  edit?: (files: Record<string, string>) => void,
): Promise<{ store: MemoryStore; workspace: Workspace }> {
  const files = taskFiles()
  edit?.(files)
  const store = createMemoryStore(files)
  return { store, workspace: await openWorkspace(store) }
}
