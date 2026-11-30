import { describe, expect, it } from 'vitest'
import type { Artifact, WorkflowDefinition } from '@/domain/artifacts/types'
import { humanizeId, nodeTitle } from '@/domain/displayNames'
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
