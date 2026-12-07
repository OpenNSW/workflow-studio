// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { prepareChain } from '@/domain/change'
import { SaveCheckError, gateSave } from '@/domain/saveCheck'
import { prepareArtifactSave, prepareCreateArtifacts } from '@/domain/workspace'
import { checkPreparedSave, tnswSaveCheck } from '@/domain/validation/saveGate'
import { NPQS_TASK_TEMPLATE, loadVariant, refOf, type Obj } from '@/test/acceptance/validationFixtures'

const NO_PINS = { pins: new Map<string, 'macro' | 'task'>() }
const TASK = 'npqs-visual-sample-draw--review'

describe('checkPreparedSave', () => {
  it('checks nothing for no parts', () => {
    expect(checkPreparedSave([])).toEqual({ checked: [], problems: [], blocking: [] })
  })

  it('checks a task template it writes, and leaves out the manifest of a created artifact', async () => {
    const ws = await loadVariant('workspace-npqs')
    const ref = refOf(ws, 'npqs', 'task_template', TASK)
    const value = { id: TASK, workflow_id: 'nope', render_config_id: 'nope' }
    const parts = await prepareChain(ws, [(w) => prepareArtifactSave(w, ref, value)])
    const gate = checkPreparedSave(parts)
    expect(gate.checked).toEqual([NPQS_TASK_TEMPLATE])
    expect(gate.blocking.map((p) => p.code)).toEqual(['render_config_missing', 'workflow_missing'])
  })

  it('checks the artifacts a create writes, but not the manifest row it adds', async () => {
    const ws = await loadVariant('workspace-npqs')
    const created = await prepareCreateArtifacts(ws, [
      {
        bundle: 'npqs',
        id: 'fresh-task',
        kind: 'task_template',
        path: 'npqs_visual_sample_draw/fresh.json',
        value: { id: 'fresh-task', workflow_id: 'missing' },
      },
    ])
    const gate = checkPreparedSave([created])
    expect(gate.checked).toEqual(['npqs/npqs_visual_sample_draw/fresh.json'])
    expect(gate.blocking.map((p) => p.code)).toEqual(['render_config_missing', 'workflow_missing'])
  })
})

describe('tnswSaveCheck through gateSave', () => {
  it('refuses a save with an error in a file it writes, naming the file and the pointer', async () => {
    const ws = await loadVariant('workspace-npqs')
    const ref = refOf(ws, 'npqs', 'task_template', TASK)
    const value = { id: TASK, workflow_id: 'nope', render_config_id: 'npqs-visual-sample-draw--review:render' }
    const parts = await prepareChain(ws, [(w) => prepareArtifactSave(w, ref, value)])
    try {
      gateSave(parts, NO_PINS)
      throw new Error('expected a refusal')
    } catch (e) {
      expect(e).toBeInstanceOf(SaveCheckError)
      expect((e as SaveCheckError).problems.map((p) => [p.path, p.pointer])).toEqual([
        [NPQS_TASK_TEMPLATE, '/workflow_id'],
      ])
    }
  })

  it('lets a save through when what it writes is valid', async () => {
    const ws = await loadVariant('workspace-npqs')
    const ref = refOf(ws, 'npqs', 'task_template', TASK)
    const parts = await prepareChain(ws, [(w) => prepareArtifactSave(w, ref, { ...taskValue(ws), type: 'REVIEW' })])
    expect(tnswSaveCheck(parts, NO_PINS)).toEqual([])
  })
})

function taskValue(ws: Awaited<ReturnType<typeof loadVariant>>): Obj {
  const a = ws.bundles[0].artifacts.find((x) => x.ref.id === TASK)
  return { ...((a?.model as { value: Obj }).value ?? {}) }
}
