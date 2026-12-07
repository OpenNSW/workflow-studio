// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { validateArtifacts } from '@/domain/validation/validate'
import type { Problem } from '@/domain/validation/problem'
import {
  NPQS_NOTIFY,
  NPQS_RENDER,
  NPQS_TASK_TEMPLATE,
  loadVariant,
  refOf,
  rewrite,
  type Files,
  type Obj,
} from '@/test/acceptance/validationFixtures'

const TASK = 'npqs-visual-sample-draw--review'
const RENDER = 'npqs-visual-sample-draw--review:render'
const NOTIFY = 'npqs-sample-draw--notify-decision'

async function check(kind: string, id: string, edit: (f: Files) => void): Promise<Problem[]> {
  const ws = await loadVariant('workspace-npqs', edit)
  return validateArtifacts(ws, [refOf(ws, 'npqs', kind, id)])
}

const task = (edit: (v: Obj) => void) => check('task_template', TASK, (f) => rewrite(f, NPQS_TASK_TEMPLATE, edit))
const step = (edit: (v: Obj) => void) => check('subtask_template', NOTIFY, (f) => rewrite(f, NPQS_NOTIFY, edit))
const renderConfig = (edit: (v: Obj) => void) => check('generic_template', RENDER, (f) => rewrite(f, NPQS_RENDER, edit))
const at = (ps: readonly Problem[]): string[] => ps.map((p) => `${p.severity}:${p.code}:${p.pointer}`)

describe('task template rules', () => {
  it('finds nothing in the fixture', async () => {
    expect(await task(() => undefined)).toEqual([])
  })

  it('reports a workflow_id and a render_config_id that name nothing, or nothing at all', async () => {
    expect(at(await task((v) => (v.workflow_id = 'nope')))).toEqual(['error:workflow_missing:/workflow_id'])
    expect(at(await task((v) => delete v.workflow_id))).toEqual(['error:workflow_missing:/workflow_id'])
    expect(at(await task((v) => (v.render_config_id = 'nope')))).toEqual([
      'error:render_config_missing:/render_config_id',
    ])
    expect(at(await task((v) => (v.render_config_id = '')))).toEqual(['error:render_config_missing:/render_config_id'])
  })

  it('reports core’s parse refusals', async () => {
    expect(at(await task((v) => (v.claimable = 'yes')))).toEqual(['error:core_parse_refusal:/claimable'])
  })
})

describe('step template rules', () => {
  it('finds nothing in the fixture', async () => {
    expect(await step(() => undefined)).toEqual([])
  })

  it('reports an empty task_type, and a task_type with no descriptor as a warning', async () => {
    expect(at(await step((v) => (v.task_type = '')))).toEqual(['error:task_type_missing:/task_type'])
    expect(at(await step((v) => (v.task_type = 'UNHEARD_OF')))).toEqual(['warning:no_descriptor:/task_type'])
  })

  it('reports a property of the wrong type and a missing required one', async () => {
    expect(at(await step((v) => ((v.plugin_properties as Obj).service_id = 3)))).toEqual([
      'error:plugin_property:/plugin_properties/service_id',
    ])
    expect(at(await step((v) => delete (v.plugin_properties as Obj).path))).toEqual([
      'error:plugin_property:/plugin_properties/path',
    ])
  })

  it('cites the descriptor’s source for a plugin problem', async () => {
    const [found] = await step((v) => delete (v.plugin_properties as Obj).path)
    expect(found.source.file).toMatch(/\.go$/)
  })

  it('reports core’s parse refusals of a draft step', async () => {
    const ps = await step((v) => (v.draft = {}))
    expect(at(ps)).toEqual(['error:core_parse_refusal:/draft/command'])
  })
})

describe('render config rules', () => {
  const states = (order: unknown) => (v: Obj) => (v.states = { PENDING_USER: { actions: [], order } })
  const sectionKeys = async (): Promise<string[]> => {
    const ws = await loadVariant('workspace-npqs')
    const a = ws.bundles[0].artifacts.find((x) => x.ref.id === RENDER)
    return Object.keys((a?.model as { value: Obj }).value.sections ?? {})
  }

  it('finds nothing in the fixture', async () => {
    expect(await renderConfig(() => undefined)).toEqual([])
  })

  it('reports a section whose template is missing or unnamed, and whose projector is unnamed', async () => {
    const [key] = await sectionKeys()
    const section = (v: Obj) => (v.sections as Record<string, Obj>)[key]
    expect(at(await renderConfig((v) => (section(v).templateId = 'nope')))).toEqual([
      `error:section_template_missing:/sections/${key}/templateId`,
    ])
    expect(at(await renderConfig((v) => delete section(v).templateId))).toEqual([
      `error:section_template_missing:/sections/${key}/templateId`,
    ])
    expect(at(await renderConfig((v) => delete section(v).projector))).toEqual([
      `error:projector_missing:/sections/${key}/projector`,
    ])
  })

  it('reports an order $ref that is malformed or names no layout', async () => {
    expect(at(await renderConfig(states({ $ref: 'layouts/main' })))).toEqual([
      'error:order_ref_invalid:/states/PENDING_USER/order',
    ])
    expect(at(await renderConfig(states({ $ref: '#/layouts/none' })))).toEqual([
      'error:order_ref_invalid:/states/PENDING_USER/order',
    ])
    expect(await renderConfig(states({ $ref: '#/layouts/main' }))).toHaveLength(1)
  })

  it('warns of a layout that leaves out, repeats or invents a section', async () => {
    const keys = await sectionKeys()
    const ok = await renderConfig((v) => (v.layouts = { all: keys }))
    expect(ok).toEqual([])
    const bad = await renderConfig((v) => (v.layouts = { odd: [keys[0], keys[0], 'invented'] }))
    expect(at(bad)).toEqual(['warning:layout_not_permutation:/layouts/odd'])
    expect(bad[0].message).toMatch(/invented/)
    expect(bad[0].message).toMatch(/more than once/)
    expect(bad[0].message).toMatch(/leaves out/)
  })

  it('reports a member with the wrong JSON type', async () => {
    const ps = await renderConfig((v) => (v.layouts = { main: 'x' }))
    expect(at(ps)).toEqual(['error:wrong_json_type:/layouts/main'])
  })
})
