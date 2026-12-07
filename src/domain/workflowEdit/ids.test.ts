import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { checkEdgeId, checkNodeId, nextEdgeId, nextNodeId } from '@/domain/workflowEdit/ids'

const d: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'task_2', type: 'TASK' },
  ],
  edges: [{ id: 'e1', source_id: 'start', target_id: 'task_2' }],
}

describe('generated ids', () => {
  it('takes the smallest unused number for the type, lower case', () => {
    expect(nextNodeId(d, 'TASK')).toBe('task_1')
    expect(nextNodeId(d, 'GATEWAY')).toBe('gateway_1')
    expect(nextEdgeId(d)).toBe('e2')
  })
})

describe('checks', () => {
  it('names the empty and the repeated id, and lets an entry keep its own', () => {
    expect(checkNodeId(d, '', null)?.code).toBe('empty_id')
    expect(checkNodeId(d, 'start', 1)?.message).toContain('"start"')
    expect(checkNodeId(d, 'start', 0)).toBeNull()
    expect(checkEdgeId(d, 'e1', null)?.code).toBe('duplicate_id')
    expect(checkEdgeId(d, 'e1', 0)).toBeNull()
    expect(checkEdgeId(d, '', 0)?.message).toMatch(/empty/)
  })
})
