import { describe, expect, it } from 'vitest'
import type { Artifact } from '@/domain/artifacts/types'
import {
  assignFieldReferences,
  danglingTemplateKind,
  linkState,
  loadErrorText,
  nodeDrill,
  notFoundMessage,
  referenceAt,
  targetOf,
  taskTarget,
  usedBy,
} from '@/domain/drilldown'
import { buildReferenceIndex, type Reference } from '@/domain/references'
import { findArtifact, type Workspace } from '@/domain/workspace'
import { taskWorkspace } from '@/test/taskWorkspace'

function get(ws: Workspace, bundle: string, kind: string, id: string): Artifact {
  const found = findArtifact(ws, { bundle, kind, id })
  if (!found) throw new Error(`${bundle}/${kind}/${id} is not in the workspace`)
  return found
}

function referenceOf(ws: Workspace, from: Artifact, pointer: string): Reference {
  const found = referenceAt(buildReferenceIndex(ws), from.ref, pointer)
  if (!found) throw new Error(`no reference at ${pointer}`)
  return found
}

function nodePointer(workflow: Artifact, id: string): string {
  if (workflow.model?.kind !== 'workflow') throw new Error('not a workflow')
  return `/nodes/${workflow.model.value.nodes.findIndex((n) => n.id === id)}/task_template_id`
}

const nodeAt = (workflow: Artifact, id: string): number =>
  workflow.model?.kind === 'workflow' ? workflow.model.value.nodes.findIndex((n) => n.id === id) : -1

describe('notFoundMessage', () => {
  it('names the kinds, the id and the bundle', async () => {
    const { workspace } = await taskWorkspace()
    expect(notFoundMessage(workspace, ['workflow'], 'x', 'b')).toBe('not found: workflow x in bundle b')
    expect(notFoundMessage(workspace, ['task_template', 'subtask_template'], 'x', 'b')).toBe(
      'not found: task template or step template x in bundle b',
    )
  })

  it('says when the bundle is not loaded or no bundle is named', async () => {
    const { workspace } = await taskWorkspace()
    expect(notFoundMessage(workspace, ['workflow'], 'x', 'zz')).toBe(
      'not found: workflow x: bundle zz is not in the workspace',
    )
    expect(notFoundMessage(workspace, ['workflow'], 'x', null)).toBe('not found: workflow x: no bundle is named')
  })

  it('uses a kind it has no label for as it is', async () => {
    const { workspace } = await taskWorkspace()
    expect(notFoundMessage(workspace, ['odd_kind'], 'x', 'b')).toBe('not found: odd_kind x in bundle b')
  })
})

describe('loadErrorText', () => {
  it('is the message when it already names the line, and empty without an error', async () => {
    const { workspace } = await taskWorkspace((files) => {
      files['b/st.json'] = '{\n  "id": "st",\n'
    })
    const broken = get(workspace, 'b', 'subtask_template', 'st')
    expect(loadErrorText(broken)).toBe(broken.loadError?.message)
    expect(loadErrorText(broken)).toMatch(/line \d+/)
    expect(loadErrorText(get(workspace, 'b', 'workflow', 'macro'))).toBe('')
  })

  it('adds the position when the message lacks it, and the column only when there is one', () => {
    const error = (extra: object) => ({ loadError: { code: 'invalid_json', message: 'bad', ...extra } }) as Artifact
    expect(loadErrorText(error({ line: 4, column: 2 }))).toBe('bad (line 4, column 2)')
    expect(loadErrorText(error({ line: 4 }))).toBe('bad (line 4)')
    expect(loadErrorText(error({}))).toBe('bad')
  })
})

describe('targetOf', () => {
  it('returns the artifact the index resolved', async () => {
    const { workspace } = await taskWorkspace()
    const reference = referenceOf(workspace, get(workspace, 'b', 'task_template', 'tt'), '/workflow_id')
    expect(targetOf(workspace, reference)?.path).toBe('b/task_wf.json')
  })

  it('finds a target that failed to load, preferring the unversioned row', async () => {
    const { workspace } = await taskWorkspace((files) => {
      files['b/task_wf.json'] = '{'
      const manifest = JSON.parse(files['b/manifest.json']) as { artifacts: object[] }
      manifest.artifacts.push({ id: 'task-wf', kind: 'workflow', version: '2', path: 'task_wf_v2.json' })
      files['b/manifest.json'] = JSON.stringify(manifest)
      files['b/task_wf_v2.json'] = '{'
    })
    const reference = referenceOf(workspace, get(workspace, 'b', 'task_template', 'tt'), '/workflow_id')
    expect(reference.target).toBeNull()
    const found = targetOf(workspace, reference)
    expect(found?.path).toBe('b/task_wf.json')
    expect(found?.loadError).toBeTruthy()
  })

  it('finds nothing for a dangling link, or one that names no bundle', async () => {
    const { workspace } = await taskWorkspace()
    const macro = get(workspace, 'b', 'workflow', 'macro')
    const dangling = referenceOf(workspace, macro, nodePointer(macro, 'lost'))
    expect(targetOf(workspace, dangling)).toBeUndefined()
    expect(targetOf(workspace, { ...dangling, targetBundle: null })).toBeUndefined()
    expect(targetOf(workspace, { ...dangling, targetBundle: 'zz' })).toBeUndefined()
  })
})

describe('linkState', () => {
  it('opens a workflow in the same bundle with "Open workflow"', async () => {
    const { workspace } = await taskWorkspace()
    const macro = get(workspace, 'b', 'workflow', 'macro')
    const state = linkState(workspace, referenceOf(workspace, macro, nodePointer(macro, 'same')))
    expect(state).toMatchObject({ state: 'resolved', openLabel: 'Open workflow' })
  })

  it('labels a cross-bundle workflow link by where it starts', async () => {
    const { workspace } = await taskWorkspace()
    const macro = get(workspace, 'b', 'workflow', 'macro')
    const reference = referenceOf(workspace, macro, nodePointer(macro, 'same'))
    const other = get(workspace, 'c', 'workflow', 'other')
    const across = { ...reference, target: other.ref }
    expect(linkState(workspace, across)).toMatchObject({ state: 'resolved', openLabel: 'Open workflow in c' })
    expect(linkState(workspace, { ...across, from: { ...across.from, bundle: 'tnsw' } })).toMatchObject({
      openLabel: 'Open the agency side',
    })
  })

  it('opens a task template as a task, and offers nothing for other kinds', async () => {
    const { workspace } = await taskWorkspace()
    const macro = get(workspace, 'b', 'workflow', 'macro')
    expect(linkState(workspace, referenceOf(workspace, macro, nodePointer(macro, 'run')))).toMatchObject({
      state: 'resolved',
      open: { screen: 'task', bundle: 'b', templateId: 'tt', kinds: ['task_template'] },
      openLabel: 'Open task',
    })
    const template = get(workspace, 'b', 'task_template', 'tt')
    expect(linkState(workspace, referenceOf(workspace, template, '/render_config_id'))).toMatchObject({
      state: 'resolved',
      open: null,
      openLabel: null,
    })
  })

  it('is broken for a target that failed to load and missing for one that is not there', async () => {
    const { workspace } = await taskWorkspace((files) => {
      files['b/render.json'] = '{'
    })
    const template = get(workspace, 'b', 'task_template', 'tt')
    expect(linkState(workspace, referenceOf(workspace, template, '/render_config_id'))).toMatchObject({
      state: 'broken',
    })
    const macro = get(workspace, 'b', 'workflow', 'macro')
    expect(linkState(workspace, referenceOf(workspace, macro, nodePointer(macro, 'lost')))).toEqual({
      state: 'missing',
      message: 'not found: task template or step template missing-template in bundle b',
      bundleMissing: false,
    })
  })

  it('marks a link with no bundle, or into a bundle that is not loaded, as bundleMissing', async () => {
    const { workspace } = await taskWorkspace()
    const macro = get(workspace, 'b', 'workflow', 'macro')
    const dangling = referenceOf(workspace, macro, nodePointer(macro, 'lost'))
    expect(linkState(workspace, { ...dangling, targetBundle: null })).toMatchObject({ bundleMissing: true })
    expect(linkState(workspace, { ...dangling, targetBundle: 'zz' })).toMatchObject({ bundleMissing: true })
  })
})

describe('assignFieldReferences', () => {
  const reference = (pointer: string, pointers = [pointer]): Reference => ({
    from: { bundle: 'b', kind: 'subtask_template', id: 's', version: '' },
    pointer,
    targetId: pointer,
    targetKinds: ['workflow'],
    targetBundle: 'b',
    pointers,
    target: null,
  })

  it('gives each pointer to its deepest field, never to a field that only shares a prefix', () => {
    const a = reference('/p/a/0')
    const deep = reference('/p/a/x/1')
    const ab = reference('/p/ab')
    const { byField, other } = assignFieldReferences([a, deep, ab], ['/p/a', '/p/a/x', '/p/ab'])
    expect(byField.get('/p/a')).toEqual([a])
    expect(byField.get('/p/a/x')).toEqual([deep])
    expect(byField.get('/p/ab')).toEqual([ab])
    expect(other).toEqual([])
  })

  it('lists a reference once per field and keeps one with no field in other', () => {
    const twice = reference('/p/m/0', ['/p/m/0', '/p/m/1'])
    const stray = reference('/p/zz')
    const partly = reference('/p/m/2', ['/p/m/2', '/p/zz'])
    const { byField, other } = assignFieldReferences([twice, stray, partly], ['/p/m'])
    expect(byField.get('/p/m')).toEqual([twice, partly])
    expect(other).toEqual([stray])
  })

  it('has no entries without fields', () => {
    const only = reference('/p/a')
    expect(assignFieldReferences([only], [])).toEqual({ byField: new Map(), other: [only] })
  })
})

describe('nodeDrill', () => {
  it('opens a TASK that names a task template as a task', async () => {
    const { workspace } = await taskWorkspace()
    const index = buildReferenceIndex(workspace)
    const macro = get(workspace, 'b', 'workflow', 'macro')
    expect(nodeDrill(workspace, index, macro, nodeAt(macro, 'run'))).toMatchObject({
      kind: 'task',
      open: { screen: 'task', bundle: 'b', templateId: 'tt', kinds: ['task_template'] },
    })
  })

  it('reads a dangling TASK as a task above the task level and as an empty step at it', async () => {
    const { workspace } = await taskWorkspace()
    const index = buildReferenceIndex(workspace)
    const macro = get(workspace, 'b', 'workflow', 'macro')
    expect(nodeDrill(workspace, index, macro, nodeAt(macro, 'lost'))).toMatchObject({
      kind: 'task',
      open: { templateId: 'missing-template', kinds: ['task_template', 'subtask_template'] },
    })
    const flow = get(workspace, 'b', 'workflow', 'task-wf')
    expect(nodeDrill(workspace, index, flow, nodeAt(flow, 'lost-step'))).toMatchObject({ kind: 'step', step: null })
    expect(nodeDrill(workspace, index, flow, nodeAt(flow, 'form'))).toMatchObject({
      kind: 'step',
      step: { path: 'b/st.json' },
    })
  })

  it('opens the workflow of a SAME_TEMPLATE split, with no open for a missing one', async () => {
    const { workspace } = await taskWorkspace()
    const index = buildReferenceIndex(workspace)
    const macro = get(workspace, 'b', 'workflow', 'macro')
    expect(nodeDrill(workspace, index, macro, nodeAt(macro, 'same'))).toMatchObject({
      kind: 'workflow',
      open: { screen: 'workflow', ref: { id: 'sub' } },
    })
    expect(nodeDrill(workspace, index, macro, nodeAt(macro, 'lost-split'))).toMatchObject({
      kind: 'workflow',
      open: null,
    })
  })

  it('opens a SAME_TEMPLATE target that failed to load', async () => {
    const { workspace } = await taskWorkspace((files) => {
      files['b/sub.json'] = '{'
    })
    const macro = get(workspace, 'b', 'workflow', 'macro')
    expect(nodeDrill(workspace, buildReferenceIndex(workspace), macro, nodeAt(macro, 'same'))).toMatchObject({
      kind: 'workflow',
      open: { screen: 'workflow', ref: { id: 'sub' } },
    })
  })

  it('says a DIFFERENT_TEMPLATES split is known at run time, and nothing else leads anywhere', async () => {
    const { workspace } = await taskWorkspace()
    const index = buildReferenceIndex(workspace)
    const macro = get(workspace, 'b', 'workflow', 'macro')
    expect(nodeDrill(workspace, index, macro, nodeAt(macro, 'various'))).toEqual({ kind: 'runtime' })
    expect(nodeDrill(workspace, index, macro, nodeAt(macro, 'bare-split'))).toEqual({ kind: 'none' })
    expect(nodeDrill(workspace, index, macro, nodeAt(macro, 'gate'))).toEqual({ kind: 'none' })
    expect(nodeDrill(workspace, index, macro, 99)).toEqual({ kind: 'none' })
  })

  it('leads nowhere from an artifact that is not a loaded workflow', async () => {
    const { workspace } = await taskWorkspace()
    const index = buildReferenceIndex(workspace)
    expect(nodeDrill(workspace, index, get(workspace, 'b', 'task_template', 'tt'), 0)).toEqual({ kind: 'none' })
  })

  it('follows the kind of a step template that failed to load', async () => {
    const { workspace } = await taskWorkspace((files) => {
      files['b/st.json'] = '{'
    })
    const flow = get(workspace, 'b', 'workflow', 'task-wf')
    const drill = nodeDrill(workspace, buildReferenceIndex(workspace), flow, nodeAt(flow, 'form'))
    expect(drill).toMatchObject({ kind: 'step' })
    if (drill.kind === 'step') expect(drill.step?.loadError).toBeTruthy()
  })
})

describe('usedBy', () => {
  it('lists the task templates that run the workflow', async () => {
    const { workspace } = await taskWorkspace()
    const index = buildReferenceIndex(workspace)
    const users = usedBy(index, get(workspace, 'b', 'workflow', 'task-wf').ref)
    expect(users.map((r) => r.from.id)).toEqual(['tt'])
    expect(usedBy(index, get(workspace, 'b', 'workflow', 'macro').ref)).toEqual([])
  })
})

describe('taskTarget', () => {
  it('looks among task templates unless told otherwise', () => {
    expect(taskTarget('b', 't')).toEqual({ screen: 'task', bundle: 'b', templateId: 't', kinds: ['task_template'] })
    expect(taskTarget('b', 't', ['task_template', 'subtask_template']).kinds).toEqual([
      'task_template',
      'subtask_template',
    ])
  })
})

describe('danglingTemplateKind', () => {
  it('is a step template in a task-level workflow and a task template anywhere else', async () => {
    const { workspace } = await taskWorkspace()
    const index = buildReferenceIndex(workspace)
    expect(danglingTemplateKind(index, get(workspace, 'b', 'workflow', 'task-wf').ref)).toBe('subtask_template')
    expect(danglingTemplateKind(index, get(workspace, 'b', 'workflow', 'macro').ref)).toBe('task_template')
    expect(danglingTemplateKind(index, get(workspace, 'c', 'workflow', 'other').ref)).toBe('task_template')
  })
})
