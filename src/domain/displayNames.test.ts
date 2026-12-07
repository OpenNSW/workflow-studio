import { describe, expect, it } from 'vitest'
import type { Artifact, WorkflowDefinition } from '@/domain/artifacts/types'
import { artifactTitle, humanizeId, linkTitle, nodeTitle } from '@/domain/displayNames'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { buildReferenceIndex } from '@/domain/references'
import type { Workspace } from '@/domain/workspace'

describe('humanizeId', () => {
  it('drops leading step tokens and capitalises', () => {
    expect(humanizeId('n3_2_review-step')).toBe('Review step')
    expect(humanizeId('0b_x')).toBe('X')
  })

  it('keeps an id made only of step tokens, and reports an empty id', () => {
    expect(humanizeId('n4_1')).toBe('1')
    expect(humanizeId('___')).toBe('___')
    expect(humanizeId('')).toBe('(no id)')
  })
})

function artifact(ref: Partial<Artifact['ref']>, model: Artifact['model'], path: string): Artifact {
  return {
    ref: { bundle: 'b', kind: 'workflow', id: 'x', version: '', ...ref },
    path,
    rowPath: path,
    model,
    loadError: null,
    warnings: [],
    problems: [],
    source: null,
  }
}

describe('nodeTitle', () => {
  const definition: WorkflowDefinition = {
    id: 'w',
    nodes: [
      { id: 'named', type: 'TASK', name: 'Given name', task_template_id: 'tt' },
      { id: 'n1_render_me', type: 'TASK', task_template_id: 'tt' },
      { id: 'n2_no_template', type: 'TASK', task_template_id: 'missing' },
      { id: 'gw_choose', type: 'GATEWAY', name: '  ' },
      { id: '', type: 'END' },
    ],
    edges: [],
  }
  const workflow = artifact({}, { kind: 'workflow', value: definition }, 'b/w.json')
  const template = artifact(
    { kind: 'task_template', id: 'tt' },
    { kind: 'task_template', value: { id: 'tt', render_config_id: 'rc' } },
    'b/tt.json',
  )
  const render = artifact(
    { kind: 'generic_template', id: 'rc' },
    { kind: 'generic_template', shape: 'render_config', value: { title: 'Rendered title', sections: {} } },
    'b/rc.json',
  )
  const ws = { bundles: [{ name: 'b', artifacts: [workflow, template, render] }], plugins: [] } as unknown as Workspace
  const index = buildReferenceIndex(ws)

  it('uses the node name first', () => {
    expect(nodeTitle(ws, index, workflow, 0)).toBe('Given name')
  })

  it('then the render config title of a TASK, then the readable id', () => {
    expect(nodeTitle(ws, index, workflow, 1)).toBe('Rendered title')
    expect(nodeTitle(ws, index, workflow, 2)).toBe('No template')
    expect(nodeTitle(ws, index, workflow, 3)).toBe('Gw choose')
    expect(nodeTitle(ws, index, workflow, 4)).toBe('(no id)')
  })

  it('reports no id for a missing node or an artifact that is not a workflow', () => {
    expect(nodeTitle(ws, index, workflow, 9)).toBe('(no id)')
    expect(nodeTitle(ws, index, template, 0)).toBe('(no id)')
  })

  it('ignores a render config whose title is not text', () => {
    const odd = {
      ...render,
      model: { kind: 'generic_template', shape: 'render_config', value: { title: 4 } },
    } as Artifact
    const ws2 = { bundles: [{ name: 'b', artifacts: [workflow, template, odd] }], plugins: [] } as unknown as Workspace
    expect(nodeTitle(ws2, buildReferenceIndex(ws2), workflow, 1)).toBe('Render me')
  })
})

describe('artifactTitle', () => {
  async function workspace() {
    const manifest = {
      artifacts: [
        { id: 'w', kind: 'workflow', version: '', path: 'w.json' },
        { id: 'w-unnamed', kind: 'workflow', version: '', path: 'wu.json' },
        { id: 'tt', kind: 'task_template', version: '', path: 'tt.json' },
        { id: 'tt-none', kind: 'task_template', version: '', path: 'ttn.json' },
        { id: 'tt-missing', kind: 'task_template', version: '', path: 'ttm.json' },
        { id: 'render', kind: 'generic_template', version: '', path: 'render.json' },
        { id: 'untitled', kind: 'generic_template', version: '', path: 'untitled.json' },
        { id: 'form', kind: 'generic_template', version: '', path: 'form.json' },
        { id: 'step', kind: 'subtask_template', version: '', path: 'step.json' },
        { id: 'broken', kind: 'workflow', version: '', path: 'broken.json' },
      ],
    }
    const files = {
      'b/manifest.json': JSON.stringify(manifest),
      'b/w.json': JSON.stringify({ id: 'w', name: 'Export permit', nodes: [], edges: [] }),
      'b/wu.json': JSON.stringify({ id: 'w-unnamed', name: '  ', nodes: [], edges: [] }),
      'b/tt.json': JSON.stringify({ id: 'tt', render_config_id: 'render' }),
      'b/ttn.json': JSON.stringify({ id: 'tt-none' }),
      'b/ttm.json': JSON.stringify({ id: 'tt-missing', render_config_id: 'nowhere' }),
      'b/render.json': JSON.stringify({ title: 'Officer review', sections: {} }),
      'b/untitled.json': JSON.stringify({ sections: {} }),
      'b/form.json': JSON.stringify({ title: 'Not a render config', schema: {} }),
      'b/step.json': JSON.stringify({ id: 'step', name: 'ignored' }),
      'b/broken.json': '{ "nodes": ',
    }
    return openWorkspace(createMemoryStore(files))
  }

  it('is a workflow’s name, a render config’s title, and a task template’s render config title', async () => {
    const ws = await workspace()
    const index = buildReferenceIndex(ws)
    const title = (id: string): string =>
      artifactTitle(
        ws,
        index,
        ws.bundles[0].artifacts.find((a) => a.ref.id === id)!,
      )
    expect(title('w')).toBe('Export permit')
    expect(title('render')).toBe('Officer review')
    expect(title('tt')).toBe('Officer review')
  })

  it('is empty for an artifact with no name of its own', async () => {
    const ws = await workspace()
    const index = buildReferenceIndex(ws)
    const title = (id: string): string =>
      artifactTitle(
        ws,
        index,
        ws.bundles[0].artifacts.find((a) => a.ref.id === id)!,
      )
    for (const id of ['w-unnamed', 'tt-none', 'tt-missing', 'untitled', 'form', 'step', 'broken']) {
      expect(title(id), id).toBe('')
    }
  })
})

describe('linkTitle', () => {
  async function workspace() {
    const rows = [
      ['w', 'workflow', 'w.json'],
      ['tt', 'task_template', 'tt.json'],
      ['render', 'generic_template', 'render.json'],
      ['form', 'generic_template', 'form.json'],
      ['schema-form', 'generic_template', 'sf.json'],
      ['bare-form', 'generic_template', 'bf.json'],
      ['step', 'subtask_template', 'step.json'],
    ]
    const files = {
      'b/manifest.json': JSON.stringify({
        artifacts: rows.map(([id, kind, path]) => ({ id, kind, path, version: '' })),
      }),
      'b/w.json': JSON.stringify({ id: 'w', name: 'Export permit', nodes: [], edges: [] }),
      'b/tt.json': JSON.stringify({ id: 'tt', render_config_id: 'render' }),
      'b/render.json': JSON.stringify({ title: 'Officer review', sections: {} }),
      'b/form.json': JSON.stringify({ title: 'Boat note', schema: { type: 'object', title: 'Schema title' } }),
      'b/sf.json': JSON.stringify({ schema: { type: 'object', title: 'Schema title' } }),
      'b/bf.json': JSON.stringify({ title: ' ', schema: { type: 'object' } }),
      'b/step.json': JSON.stringify({ id: 'step', task_type: 'USER_INPUT' }),
    }
    const ws = await openWorkspace(createMemoryStore(files))
    const of = (id: string) => ws.bundles[0].artifacts.find((a) => a.ref.id === id)!
    return { ws, of }
  }

  it('is a form’s title, else its schema’s title, else what the workspace list calls the target', async () => {
    const { ws, of } = await workspace()
    const index = buildReferenceIndex(ws)
    expect(linkTitle(ws, of('form'), index)).toBe('Boat note')
    expect(linkTitle(ws, of('schema-form'), index)).toBe('Schema title')
    expect(linkTitle(ws, of('w'), index)).toBe('Export permit')
    expect(linkTitle(ws, of('render'), index)).toBe('Officer review')
    expect(linkTitle(ws, of('tt'), index)).toBe('Officer review')
  })

  it('is null for a target with no name of its own, and for a task template without an index', async () => {
    const { ws, of } = await workspace()
    const index = buildReferenceIndex(ws)
    expect(linkTitle(ws, of('bare-form'), index)).toBeNull()
    expect(linkTitle(ws, of('step'), index)).toBeNull()
    expect(linkTitle(ws, of('tt'))).toBeNull()
    expect(linkTitle(ws, of('w'))).toBe('Export permit')
  })
})
