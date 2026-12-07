import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { createWorkflow, createWorkflowSteps } from '@/domain/workflowEdit/create'

const files = () => ({
  'b/manifest.json': JSON.stringify({ artifacts: [] }),
})

describe('createWorkflow', () => {
  it('writes the file, the manifest row and a layout that pins the level, in one change', async () => {
    const store = createMemoryStore(files())
    const ws = await openWorkspace(store)
    const out = await createWorkflow(store, ws, { bundle: 'b', id: 'f', level: 'macro', path: 'sub/f.json' })
    expect(out.applied.written).toBe(true)
    expect(store.changes()).toHaveLength(1)
    expect(Object.keys(store.files()).sort()).toEqual(['b/manifest.json', 'b/sub/.layout/f.layout', 'b/sub/f.json'])
    expect(store.files()['b/sub/.layout/f.layout']).toContain('"level": "macro"')
  })

  it('refuses a path that doesn’t end in .json and writes nothing', async () => {
    const store = createMemoryStore(files())
    const ws = await openWorkspace(store)
    await expect(
      createWorkflow(store, ws, { bundle: 'b', id: 'f', level: 'task', path: 'f.txt' }),
    ).rejects.toMatchObject({
      code: 'invalid_path',
    })
    expect(store.changes()).toHaveLength(0)
  })

  it('has a create step and a layout step', () => {
    expect(createWorkflowSteps({ bundle: 'b', id: 'f', level: 'task', path: 'f.json' })).toHaveLength(2)
  })
})
