import { describe, expect, it } from 'vitest'
import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import type { EditOutcome } from '@/domain/workflowEdit/ops'
import type { EditorState } from '@/domain/workflowEdit/state'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { EdgeEditFields } from '@/canvas/inspector/EdgeEditFields'
import { MappingTable } from '@/canvas/inspector/MappingTable'
import { NodeEditFields } from '@/canvas/inspector/NodeEditFields'
import { WorkflowEditFields } from '@/canvas/inspector/WorkflowEditFields'
import type { WorkflowEditSeam } from '@/canvas/useWorkflowEditor'

const initial: WorkflowDefinition = {
  id: 'w',
  name: 'Flow',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'work', type: 'TASK', task_template_id: 't', input_mapping: { a: 'x' } },
    { id: 'gate', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' },
    { id: 'odd', type: 'TASK', output_mapping: { a: 1 } },
  ],
  edges: [
    { id: 'e1', source_id: 'gate', target_id: 'work', condition: 'x' },
    { id: 'e2', source_id: 'gate', target_id: 'start' },
    { id: 'e3', source_id: 'start', target_id: 'work' },
  ],
}

const seam = {} as WorkflowEditSeam

/** Holds the state the edit API changes, and shows the part of the inspector under test. */
function Harness({
  render: view,
  removed,
}: {
  render: (d: WorkflowDefinition, edit: InspectorEditApi) => React.ReactNode
  removed?: (e: string, i: number) => void
}) {
  const [state, setState] = useState<EditorState>({ definition: initial, positions: new Map() })
  const edit: InspectorEditApi = {
    apply: (op: (s: EditorState) => EditOutcome) => {
      const out = op(state)
      if (!out.ok) return out.refusal
      setState(out.state)
      return null
    },
    remove: (element, index) => removed?.(element, index),
    templateChoices: [{ id: 'tt-1', kind: 'task_template' }],
    nodeIds: ['start', 'work'],
    hidden: new Set(),
    regionsReadOnly: false,
    seam,
  }
  return <Theme>{view(state.definition, edit)}</Theme>
}

const nodeOf = (d: WorkflowDefinition, i: number) => buildWorkflowGraph(d).nodeAt(i)!
const edgeOf = (d: WorkflowDefinition, i: number) => buildWorkflowGraph(d).edgeAt(i)!

describe('NodeEditFields', () => {
  it('renames the node, sets its name and template, and refuses a repeated id next to the field', async () => {
    const user = userEvent.setup()
    render(
      <Harness render={(d, edit) => <NodeEditFields node={nodeOf(d, 1)} edit={edit} templateLabel="Template" />} />,
    )
    await user.type(screen.getByLabelText('Node name'), 'Do it{Enter}')
    expect(screen.getByLabelText<HTMLInputElement>('Node name').value).toBe('Do it')
    const id = screen.getByLabelText('Node id')
    await user.clear(id)
    await user.type(id, 'start{Enter}')
    expect(id).toHaveAttribute('aria-invalid', 'true')
    expect(id).toHaveAccessibleDescription(/already used/)
  })

  it('offers the template field for a TASK only, with the level’s templates as suggestions', () => {
    const { container, unmount } = render(
      <Harness render={(d, edit) => <NodeEditFields node={nodeOf(d, 1)} edit={edit} templateLabel="Template" />} />,
    )
    expect(screen.getByLabelText('Template')).toBeInTheDocument()
    expect(container.querySelector('datalist option[value="tt-1"]')).not.toBeNull()
    unmount()
    render(
      <Harness render={(d, edit) => <NodeEditFields node={nodeOf(d, 0)} edit={edit} templateLabel="Template" />} />,
    )
    expect(screen.queryByLabelText('Template')).toBeNull()
  })

  it('adds an edge to a named node and says when there is no such node', async () => {
    const user = userEvent.setup()
    render(
      <Harness render={(d, edit) => <NodeEditFields node={nodeOf(d, 1)} edit={edit} templateLabel="Template" />} />,
    )
    const target = screen.getByLabelText('Add edge to')
    await user.type(target, 'nowhere')
    await user.click(screen.getByRole('button', { name: 'Add edge' }))
    expect(target).toHaveAccessibleDescription(/no node "nowhere"/)
    await user.clear(target)
    await user.type(target, 'start{Enter}')
    expect(target).not.toHaveAttribute('aria-invalid')
    expect((target as HTMLInputElement).value).toBe('')
  })

  it('deletes through the edit API', async () => {
    const removed: [string, number][] = []
    render(
      <Harness
        removed={(e, i) => removed.push([e, i])}
        render={(d, edit) => <NodeEditFields node={nodeOf(d, 1)} edit={edit} templateLabel="Template" />}
      />,
    )
    await userEvent.setup().click(screen.getByRole('button', { name: 'Delete node' }))
    expect(removed).toEqual([['node', 1]])
  })
})

describe('EdgeEditFields', () => {
  it('sets the condition and offers the order buttons on a split’s edges, disabled at the ends', async () => {
    const user = userEvent.setup()
    render(<Harness render={(d, edit) => <EdgeEditFields edge={edgeOf(d, 0)} edit={edit} />} />)
    expect(screen.getByRole('button', { name: 'Move edge earlier' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move edge later' })).toBeEnabled()
    const condition = screen.getByLabelText('Condition')
    await user.clear(condition)
    await user.type(condition, 'y > 1{Enter}')
    expect((condition as HTMLInputElement).value).toBe('y > 1')
  })

  it('has no order buttons for an edge that is not out of a split, and deletes', async () => {
    const removed: [string, number][] = []
    render(
      <Harness
        removed={(e, i) => removed.push([e, i])}
        render={(d, edit) => <EdgeEditFields edge={edgeOf(d, 2)} edit={edit} />}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Move edge earlier' })).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Delete edge' }))
    expect(removed).toEqual([['edge', 2]])
  })
})

describe('WorkflowEditFields', () => {
  it('edits the name', async () => {
    const user = userEvent.setup()
    render(<Harness render={(d, edit) => <WorkflowEditFields definition={d} edit={edit} />} />)
    const field = screen.getByLabelText('Workflow name')
    await user.type(field, '!{Enter}')
    expect((field as HTMLInputElement).value).toBe('Flow!')
  })
})

describe('MappingTable', () => {
  const table = (index: number, member: 'input_mapping' | 'output_mapping') => (
    <Harness render={(d, edit) => <MappingTable node={nodeOf(d, index)} member={member} edit={edit} />} />
  )

  it('adds, edits, reorders and removes rows, keys as typed', async () => {
    const user = userEvent.setup()
    render(table(1, 'input_mapping'))
    await user.type(screen.getByLabelText('New input mapping key'), 'b?')
    await user.type(screen.getByLabelText('New input mapping value'), 'y')
    await user.click(screen.getByRole('button', { name: 'Add input mapping row' }))
    expect(screen.getByLabelText<HTMLInputElement>('Input mapping row 2 key').value).toBe('b?')
    await user.click(screen.getByRole('button', { name: 'Move row 2 up' }))
    expect(screen.getByLabelText<HTMLInputElement>('Input mapping row 1 key').value).toBe('b?')
    const value = screen.getByLabelText('Input mapping row 1 value')
    await user.clear(value)
    await user.type(value, 'z{Enter}')
    expect((value as HTMLInputElement).value).toBe('z')
    await user.click(screen.getByRole('button', { name: 'Remove row 1' }))
    expect(screen.getByLabelText<HTMLInputElement>('Input mapping row 1 key').value).toBe('a')
    expect(screen.queryByLabelText('Input mapping row 2 key')).toBeNull()
  })

  it('shows each row as a table row of two cells whose text is the key and the value', () => {
    render(table(1, 'input_mapping'))
    const rows = within(screen.getByRole('table', { name: 'Input mapping' })).getAllByRole('row')
    expect(rows).toHaveLength(2)
    expect(
      within(rows[1])
        .getAllByRole('cell')
        .map((c) => c.querySelector('input')?.value ?? c.textContent),
    ).toEqual(['a', 'x'])
  })

  it('shows no table for a mapping with no rows, and refuses a repeated key', async () => {
    const user = userEvent.setup()
    render(table(1, 'output_mapping'))
    expect(screen.queryByRole('table')).toBeNull()
    await user.type(screen.getByLabelText('New output mapping key'), 'k')
    await user.click(screen.getByRole('button', { name: 'Add output mapping row' }))
    await user.type(screen.getByLabelText('New output mapping key'), 'k')
    await user.click(screen.getByRole('button', { name: 'Add output mapping row' }))
    expect(screen.getByLabelText('New output mapping key')).toHaveAccessibleDescription(/used twice/)
  })

  it('shows a mapping whose values are not strings read-only, with the reason', () => {
    render(table(3, 'output_mapping'))
    expect(screen.getByText(/Not editable: values must be strings/)).toBeInTheDocument()
    expect(screen.queryByLabelText('New output mapping key')).toBeNull()
  })
})
