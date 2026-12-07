import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { paletteFor, templateChoices } from '@/domain/workflowEdit/palette'

async function workspace() {
  const rows = [
    { id: 'tt', kind: 'task_template', version: '', path: 'tt.json' },
    { id: 'broken-tt', kind: 'task_template', version: '', path: 'broken.json' },
    { id: 'st-a', kind: 'subtask_template', version: '', path: 'st-a.json' },
    { id: 'st-b', kind: 'subtask_template', version: '', path: 'st-b.json' },
    { id: 'st-none', kind: 'subtask_template', version: '', path: 'st-none.json' },
    { id: 'st-custom', kind: 'subtask_template', version: '', path: 'st-custom.json' },
  ]
  return openWorkspace(
    createMemoryStore({
      'b/manifest.json': JSON.stringify({ artifacts: rows }),
      'b/tt.json': JSON.stringify({ id: 'tt' }),
      'b/broken.json': '{',
      'b/st-a.json': JSON.stringify({ id: 'st-a', task_type: 'USER_INPUT' }),
      'b/st-b.json': JSON.stringify({ id: 'st-b', task_type: 'USER_INPUT' }),
      'b/st-none.json': JSON.stringify({ id: 'st-none' }),
      'b/st-custom.json': JSON.stringify({ id: 'st-custom', task_type: 'NOT_A_PLUGIN' }),
    }),
  )
}

describe('paletteFor', () => {
  it('lists the loaded task templates only, for a macro workflow', async () => {
    const groups = paletteFor(await workspace(), 'b', 'macro')
    expect(groups.map((g) => g.key)).toEqual(['nodes', 'task_templates'])
    expect(groups[1].entries.map((e) => e.label)).toEqual(['tt'])
  })

  it('groups step templates by plugin and puts the ones with no descriptor last', async () => {
    const groups = paletteFor(await workspace(), 'b', 'task')
    expect(groups.map((g) => g.key)).toEqual(['nodes', 'plugin:USER_INPUT', 'opaque'])
    expect(groups[1].entries.map((e) => e.label)).toEqual(['st-a', 'st-b'])
    expect(groups[2].entries.map((e) => e.label)).toEqual(['st-custom', 'st-none'])
  })

  it('gives only the node types for a bundle with no templates', async () => {
    expect(paletteFor(await workspace(), 'missing', 'conflict').map((g) => g.key)).toEqual(['nodes'])
  })

  it('offers both kinds for a level that is not known, and the matching choices', async () => {
    const ws = await workspace()
    expect(paletteFor(ws, 'b', 'unknown').map((g) => g.key)).toEqual([
      'nodes',
      'task_templates',
      'plugin:USER_INPUT',
      'opaque',
    ])
    expect(templateChoices(ws, 'b', 'conflict').map((c) => c.kind)).toContain('task_template')
    expect(templateChoices(ws, 'b', 'conflict').map((c) => c.kind)).toContain('subtask_template')
  })
})
