import { describe, expect, it } from 'vitest'
import { createMemoryStore } from '@/domain/memoryStore'
import { openWorkspace } from '@/domain/workspace'
import { buildReferenceIndex } from '@/domain/references'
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

describe('groupWorkflows', () => {
  it('returns no groups for no workflows', async () => {
    const { ws } = await open({}, [])
    expect(groupWorkflows([], buildReferenceIndex(ws))).toEqual([])
  })

  it('puts a workflow no template names, with no level evidence, under Other with a reason', async () => {
    const { ws, workflows } = await open({ 'b/a.json': wf('a') }, [row('a', 'workflow', 'a.json')])
    const groups = groupWorkflows(workflows, buildReferenceIndex(ws))
    expect(groups.map((g) => g.key)).toEqual(['other'])
    expect(groups[0].rows[0].reason).toBe("Its level can't be told from its links.")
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
})
