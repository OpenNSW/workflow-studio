import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { createMemoryStore } from '@/domain/memoryStore'
import { findArtifact, openWorkspace } from '@/domain/workspace'
import { buildReferenceIndex } from '@/domain/references'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import type { CanvasSelection } from '@/canvas/graph/selection'
import { Inspector } from '@/canvas/Inspector'

const WORKFLOW = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'fork', type: 'GATEWAY', gateway_type: 'PARALLEL_SPLIT' },
    { id: 'a', type: 'TASK', task_template_id: 'missing-template', input_mapping: {}, extra: [1, 2] },
    { id: 'b', type: 'TASK', task_template_id: 'tt', output_mapping: { out: 'in' }, timer: { duration: 'PT1H' } },
    { id: 'x', type: 'WAIT', name: 3 },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'fork' },
    { id: 'z', source_id: 'fork', target_id: 'a', condition: 'x > 1', weight: 5 },
    { id: 'y', source_id: 'fork', target_id: 'b' },
  ],
}

async function setup(selection: CanvasSelection) {
  const store = createMemoryStore({
    'bundle/manifest.json': JSON.stringify({
      artifacts: [
        { id: 'w', kind: 'workflow', version: '', path: 'w.json' },
        { id: 'tt', kind: 'task_template', version: '', path: 'tt.json' },
      ],
    }),
    'bundle/w.json': JSON.stringify(WORKFLOW),
    'bundle/tt.json': JSON.stringify({ id: 'tt' }),
  })
  const workspace = await openWorkspace(store)
  const artifact = findArtifact(workspace, { bundle: 'bundle', kind: 'workflow', id: 'w' })
  if (artifact?.model?.kind !== 'workflow') throw new Error('fixture workflow did not load')
  const onSelect = vi.fn()
  render(
    <Theme>
      <Inspector
        workspace={workspace}
        artifact={artifact}
        definition={artifact.model.value}
        graph={buildWorkflowGraph(artifact.model.value)}
        index={buildReferenceIndex(workspace)}
        selection={selection}
        onSelect={onSelect}
      />
    </Theme>,
  )
  return { onSelect, panel: screen.getByRole('complementary', { name: 'Inspector' }) }
}

describe('Inspector', () => {
  it('shows the workflow when nothing is selected, and when the selection finds no drawn entry', async () => {
    const { panel } = await setup({ element: 'node', index: 99, id: 'ghost' })
    expect(within(panel).getByRole('heading', { name: 'w' })).toBeInTheDocument()
    expect(within(panel).getByText('Nodes')).toBeInTheDocument()
  })

  it('shows a node whose template is missing as not found, and keeps empty and unmodelled members visible', async () => {
    const { panel } = await setup({ element: 'node', index: 2, id: 'a' })
    expect(
      within(panel).getByText('not found: task template or step template missing-template in bundle bundle'),
    ).toBeInTheDocument()
    expect(within(panel).queryByRole('table')).not.toBeInTheDocument()
    const text = panel.textContent ?? ''
    expect(text).toContain('input_mapping{}')
    expect(text).toContain('extra[1, 2]')
  })

  it('shows an output mapping and a config block as fields, a resolved template with its path', async () => {
    const { panel } = await setup({ element: 'node', index: 3, id: 'b' })
    expect(within(panel).getByRole('table', { name: /output mapping/i })).toBeInTheDocument()
    expect(within(panel).queryByRole('table', { name: /input mapping/i })).not.toBeInTheDocument()
    expect(panel.textContent).toContain('bundle/tt.json')
    expect(panel.textContent).toContain('durationPT1H')
  })

  it('shows a node of an unknown type with a name that is not a string under Other fields', async () => {
    const { panel } = await setup({ element: 'node', index: 4, id: 'x' })
    expect(panel.textContent).toContain('name3')
  })

  it('shows an edge’s merge order for a parallel split, and selects an end when it is clicked', async () => {
    const { panel, onSelect } = await setup({ element: 'edge', index: 1, id: 'z' })
    expect(panel.textContent).toContain('Merge order 2 of 2')
    expect(panel.textContent).toContain('Position 1 of 2 out-edges of fork')
    expect(panel.textContent).not.toContain('evaluated in this order')
    expect(panel.textContent).toContain('weight5')
    await userEvent.setup().click(within(panel).getByRole('button', { name: 'fork' }))
    expect(onSelect).toHaveBeenCalledWith({ element: 'node', index: 1, id: 'fork' })
  })

  it('shows an edge without a condition as having none', async () => {
    const { panel } = await setup({ element: 'edge', index: 2, id: 'y' })
    expect(within(panel).getByText('none')).toBeInTheDocument()
    expect(panel.textContent).toContain('Merge order 1 of 2')
  })
})
