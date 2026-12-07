import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace, type Workspace } from '@/domain/workspace'
import { buildReferenceIndex, type LevelInfo, type ReferenceIndex } from '@/domain/references'
import { groupWorkflows } from '@/workspace/workflowGroups'

const wf = (id: string, nodes: unknown[] = []) => JSON.stringify({ id, nodes, edges: [] })
const row = (id: string, kind: string, path: string) => ({ id, kind, version: '', path })

async function open(files: Record<string, string>, rows: ReturnType<typeof row>[]) {
  const ws = await openWorkspace(
    createMemoryStore({ 'b/manifest.json': JSON.stringify({ artifacts: rows }), ...files }),
  )
  const workflows = ws.bundles[0].artifacts.filter((a) => a.ref.kind === 'workflow')
  return { ws, workflows }
}

/** The real index with `levelOf` replaced, so the grouping is tested without depending on how levels are inferred. */
function stubIndex(ws: Workspace, info: LevelInfo): ReferenceIndex {
  return { ...buildReferenceIndex(ws), levelOf: () => info }
}

describe('groupWorkflows', () => {
  it('returns no groups for no workflows', async () => {
    const { ws } = await open({}, [])
    expect(groupWorkflows([], buildReferenceIndex(ws))).toEqual([])
  })

  it('puts a workflow with unknown level under Other with a reason', async () => {
    const { ws, workflows } = await open({ 'b/a.json': wf('a') }, [row('a', 'workflow', 'a.json')])
    const groups = groupWorkflows(workflows, stubIndex(ws, { level: 'unknown', pinned: false, reasons: [] }))
    expect(groups.map((g) => g.key)).toEqual(['other'])
    expect(groups[0].rows[0].reason).toBe("Its level can't be told from its links.")
  })

  it('puts a workflow with a conflicting level under Other, naming the reasons', async () => {
    const { ws, workflows } = await open({ 'b/a.json': wf('a') }, [row('a', 'workflow', 'a.json')])
    const groups = groupWorkflows(workflows, stubIndex(ws, { level: 'conflict', pinned: false, reasons: ['x', 'y'] }))
    expect(groups[0].key).toBe('other')
    expect(groups[0].rows[0].reason).toBe('Its level is ambiguous: x; y')
  })

  it('puts a workflow with a load error under Other with no reason', async () => {
    const { ws, workflows } = await open({ 'b/a.json': '{ "id": ' }, [row('a', 'workflow', 'a.json')])
    const groups = groupWorkflows(workflows, buildReferenceIndex(ws))
    expect(groups.map((g) => g.key)).toEqual(['other'])
    expect(groups[0].rows[0]).toMatchObject({ runBy: [], reason: null })
  })

  it('uses a pin: a pinned task workflow no template names is a task row with no runBy', async () => {
    const { ws, workflows } = await open({ 'b/a.json': wf('a') }, [row('a', 'workflow', 'a.json')])
    const pins = new Map<string, 'macro' | 'task'>([['b/a.json', 'task']])
    const groups = groupWorkflows(workflows, buildReferenceIndex(ws, pins))
    expect(groups.map((g) => g.key)).toEqual(['task'])
    expect(groups[0].rows[0].runBy).toEqual([])
  })

  it('uses a macro pin for the macro group', async () => {
    const { ws, workflows } = await open({ 'b/a.json': wf('a') }, [row('a', 'workflow', 'a.json')])
    const groups = groupWorkflows(workflows, buildReferenceIndex(ws, new Map([['b/a.json', 'macro']])))
    expect(groups.map((g) => [g.key, g.title])).toEqual([['macro', 'Macro workflows']])
  })

  it('moves a workflow a task template names to Macro when it is pinned macro, with no runBy', async () => {
    const { ws, workflows } = await open(
      { 'b/a.json': wf('a'), 'b/t.json': JSON.stringify({ id: 't', workflow_id: 'a' }) },
      [row('a', 'workflow', 'a.json'), row('t', 'task_template', 't.json')],
    )
    const unpinned = groupWorkflows(workflows, buildReferenceIndex(ws))
    expect(unpinned[0].rows[0].runBy).toEqual(['t'])
    const pinned = groupWorkflows(workflows, buildReferenceIndex(ws, new Map([['b/a.json', 'macro']])))
    expect(pinned.map((g) => g.key)).toEqual(['macro'])
    expect(pinned[0].rows[0].runBy).toEqual([])
  })
})
