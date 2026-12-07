// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact, openWorkspace } from '@/domain/workspace'

type Row = { id: string; kind: string; version?: string; path: string }

async function index(rows: Row[], files: Record<string, unknown>, pins?: Map<string, 'macro' | 'task'>) {
  const store = createMemoryStore({
    'b/manifest.json': JSON.stringify({ artifacts: rows }),
    ...Object.fromEntries(Object.entries(files).map(([k, v]) => [`b/${k}`, JSON.stringify(v)])),
  })
  const ws = await openWorkspace(store)
  return { ws, idx: buildReferenceIndex(ws, pins) }
}

const ref = (kind: string, id: string, version = '') => ({ bundle: 'b', kind, id, version })

const ROWS: Row[] = [
  { id: 'macro', kind: 'workflow', path: 'macro.json' },
  { id: 'tt', kind: 'task_template', path: 'tt.json' },
  { id: 'step', kind: 'workflow', path: 'step.json' },
  { id: 'sub', kind: 'subtask_template', path: 'sub.json' },
  { id: 'rc', kind: 'generic_template', path: 'rc.json' },
  { id: 'form', kind: 'generic_template', path: 'form.json' },
]
const FILES = {
  'macro.json': { id: 'macro', nodes: [{ id: 'n1', type: 'TASK', task_template_id: 'tt' }], edges: [] },
  'tt.json': { id: 'tt', workflow_id: 'step', render_config_id: 'rc' },
  'step.json': { id: 'step', nodes: [{ id: 's1', type: 'TASK', task_template_id: 'sub' }], edges: [] },
  'sub.json': { id: 'sub' },
  'rc.json': { sections: { 'a/b': { templateId: 'form' }, c: {} } },
  'form.json': { schema: {} },
}

describe('buildReferenceIndex', () => {
  it('follows TASK, workflow_id, render_config_id and section templateId links', async () => {
    const { idx } = await index(ROWS, FILES)
    expect(idx.outgoing(ref('workflow', 'macro'))).toEqual([
      {
        from: ref('workflow', 'macro'),
        pointer: '/nodes/0/task_template_id',
        nodeId: 'n1',
        targetId: 'tt',
        targetKinds: ['task_template', 'subtask_template'],
        targetBundle: 'b',
        pointers: ['/nodes/0/task_template_id'],
        target: ref('task_template', 'tt'),
      },
    ])
    expect(idx.outgoing(ref('task_template', 'tt')).map((r) => [r.pointer, r.target?.id])).toEqual([
      ['/workflow_id', 'step'],
      ['/render_config_id', 'rc'],
    ])
    expect(idx.outgoing(ref('workflow', 'step'))[0].target).toEqual(ref('subtask_template', 'sub'))
    expect(idx.outgoing(ref('generic_template', 'rc')).map((r) => [r.pointer, r.target?.id])).toEqual([
      ['/sections/a~1b/templateId', 'form'],
    ])
    expect(idx.dangling).toEqual([])
  })

  it('mirrors outgoing links as incoming links', async () => {
    const { idx } = await index(ROWS, FILES)
    expect(idx.incoming(ref('task_template', 'tt')).map((r) => r.from.id)).toEqual(['macro'])
    expect(idx.incoming(ref('generic_template', 'form')).map((r) => r.from.id)).toEqual(['rc'])
    expect(idx.incoming(ref('workflow', 'macro'))).toEqual([])
  })

  it('reports a link to nothing as dangling and does not throw', async () => {
    const { idx } = await index([ROWS[0]], {
      'macro.json': { id: 'macro', nodes: [{ id: 'n1', type: 'TASK', task_template_id: 'ghost' }], edges: [] },
    })
    expect(idx.dangling).toHaveLength(1)
    expect(idx.dangling[0]).toMatchObject({ targetId: 'ghost', target: null })
    expect(idx.outgoing(ref('workflow', 'macro'))[0].target).toBeNull()
  })

  it('treats a null task_template_id, workflow_id and render_config_id as no reference', async () => {
    const { idx } = await index([ROWS[0], ROWS[1]], {
      'macro.json': { id: 'macro', nodes: [{ id: 'n1', type: 'TASK', task_template_id: null }], edges: [] },
      'tt.json': { id: 'tt', workflow_id: null, render_config_id: null },
    })
    expect(idx.outgoing(ref('workflow', 'macro'))).toEqual([])
    expect(idx.outgoing(ref('task_template', 'tt'))).toEqual([])
    expect(idx.dangling).toEqual([])
  })

  it('resolves only within the bundle of the link', async () => {
    const store = createMemoryStore({
      'a/manifest.json': JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', path: 'w.json' }] }),
      'a/w.json': JSON.stringify({ id: 'w', nodes: [{ id: 'n', type: 'TASK', task_template_id: 't' }], edges: [] }),
      'c/manifest.json': JSON.stringify({ artifacts: [{ id: 't', kind: 'task_template', path: 't.json' }] }),
      'c/t.json': JSON.stringify({ id: 't' }),
    })
    const idx = buildReferenceIndex(await openWorkspace(store))
    expect(idx.dangling).toHaveLength(1)
  })

  it('follows a SAME_TEMPLATE split to a workflow and ignores other SPLIT_TASK modes and nodes without a link', async () => {
    const { idx } = await index([ROWS[0], ROWS[2]], {
      'macro.json': {
        id: 'macro',
        nodes: [
          { id: 'sp', type: 'SPLIT_TASK', task_template_id: 'step', split_task: { mode: 'SAME_TEMPLATE' } },
          { id: 'sp2', type: 'SPLIT_TASK', task_template_id: 'x', split_task: { mode: 'DIFFERENT_TEMPLATES' } },
          { id: 'g', type: 'GATEWAY' },
          { id: 't', type: 'TASK' },
        ],
        edges: [],
      },
      'step.json': { id: 'step', nodes: [], edges: [] },
    })
    const out = idx.outgoing(ref('workflow', 'macro'))
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ nodeId: 'sp', target: ref('workflow', 'step') })
  })

  it('prefers the unversioned row when several versions match', async () => {
    const { idx } = await index(
      [
        { id: 'd', kind: 'generic_template', version: '2', path: 'd2.json' },
        { id: 'd', kind: 'generic_template', version: '', path: 'd0.json' },
      ],
      { 'd2.json': {}, 'd0.json': {} },
    )
    expect(idx.resolve('b', 'd', 'generic_template')?.path).toBe('b/d0.json')
    expect(idx.resolve('b', 'nope', 'generic_template')).toBeUndefined()
  })

  it('ignores artifacts that did not load', async () => {
    const { idx } = await index([ROWS[0]], {})
    expect(idx.outgoing(ref('workflow', 'macro'))).toEqual([])
    expect(idx.resolve('b', 'macro', 'workflow')).toBeUndefined()
  })

  describe('levelOf', () => {
    it('infers macro from TASK nodes that start task templates and task from being a workflow_id target', async () => {
      const { idx } = await index(ROWS, FILES)
      expect(idx.levelOf(ref('workflow', 'macro'))).toMatchObject({ level: 'macro', pinned: false })
      expect(idx.levelOf(ref('workflow', 'macro')).reasons).toHaveLength(1)
      expect(idx.levelOf(ref('workflow', 'step'))).toMatchObject({ level: 'task', pinned: false })
    })

    it('reads macro, not task, for TASK nodes that start subtask templates when no task template runs the workflow', async () => {
      const { idx } = await index([ROWS[2], ROWS[3]], {
        'step.json': FILES['step.json'],
        'sub.json': FILES['sub.json'],
      })
      expect(idx.levelOf(ref('workflow', 'step'))).toEqual({
        level: 'macro',
        pinned: false,
        reasons: ['no task template runs it as its workflow_id'],
      })
    })

    it('is macro for a workflow with no evidence, and unknown for non-workflows and refs that did not load', async () => {
      const { idx } = await index([ROWS[2], ROWS[1]], {
        'step.json': { id: 'step', nodes: [], edges: [] },
        'tt.json': { id: 'tt' },
      })
      expect(idx.levelOf(ref('workflow', 'step'))).toEqual({
        level: 'macro',
        pinned: false,
        reasons: ['no task template runs it as its workflow_id'],
      })
      const unknown = { level: 'unknown', pinned: false, reasons: [] }
      expect(idx.levelOf(ref('task_template', 'tt'))).toEqual(unknown)
      expect(idx.levelOf(ref('workflow', 'missing'))).toEqual(unknown)
    })

    it('is task with one reason when a task template names the workflow, whatever its TASK nodes start', async () => {
      const { idx } = await index(ROWS, {
        ...FILES,
        'step.json': { id: 'step', nodes: [{ id: 's1', type: 'TASK', task_template_id: 'tt' }], edges: [] },
      })
      const info = idx.levelOf(ref('workflow', 'step'))
      expect(info).toMatchObject({ level: 'task', pinned: false })
      expect(info.reasons).toHaveLength(1)
      expect(idx.taskTemplatesOf(ref('workflow', 'step')).map((t) => t.id)).toEqual(['tt'])
    })

    it('is macro for a workflow that starts both kinds of template, with the generic reason', async () => {
      const { idx } = await index([ROWS[0], ROWS[1], ROWS[3]], {
        'macro.json': {
          id: 'macro',
          nodes: [
            { id: 'a', type: 'TASK', task_template_id: 'tt' },
            { id: 'b', type: 'TASK', task_template_id: 'sub' },
          ],
          edges: [],
        },
        'tt.json': { id: 'tt' },
        'sub.json': { id: 'sub' },
      })
      const info = idx.levelOf(ref('workflow', 'macro'))
      expect(info.level).toBe('macro')
      expect(info.reasons).toEqual(['no task template runs it as its workflow_id'])
    })

    it('lets a pin win over the evidence', async () => {
      const { ws } = await index(ROWS, FILES)
      const macro = findArtifact(ws, { bundle: 'b', kind: 'workflow', id: 'macro' })
      const idx = buildReferenceIndex(ws, new Map([[macro?.path ?? '', 'task' as const]]))
      expect(idx.levelOf(ref('workflow', 'macro'))).toMatchObject({ level: 'task', pinned: true })
    })
  })
})
