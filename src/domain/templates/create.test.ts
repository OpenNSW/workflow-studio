import { describe, expect, it } from 'vitest'
import { applyPrepared, prepareChain } from '@/domain/change'
import { createMemoryStore } from '@/domain/memoryStore'
import { findEntry } from '@/domain/plugins/catalogue'
import { createStepSteps, createTaskSteps } from '@/domain/templates/create'
import { openWorkspace } from '@/domain/workspace'
import { fixtureFiles } from '@/test/acceptance/fixtureFiles'

const macro = { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw', version: '' }

async function open() {
  const store = createMemoryStore(fixtureFiles('workspace-npqs'))
  return { store, ws: await openWorkspace(store) }
}

describe('createTaskSteps', () => {
  it('writes the task template, workflow, render config and layout, and registers three rows', async () => {
    const { store, ws } = await open()
    const steps = createTaskSteps({
      bundle: 'npqs',
      macro,
      id: 'inspect-goods',
      folder: 'npqs_visual_sample_draw/inspect-goods',
      type: 'APPLICATION',
      title: 'Inspect goods',
    })
    const parts = await prepareChain(ws, steps)
    expect(parts.map((p) => p.kind)).toEqual(['create', 'layout_save'])
    await applyPrepared(store, parts, 'Create task inspect-goods')
    const files = store.files()
    expect(JSON.parse(files['npqs/npqs_visual_sample_draw/inspect-goods/render.json'])).toEqual({
      id: 'inspect-goods:render',
      type: 'APPLICATION',
      title: 'Inspect goods',
      sections: {},
    })
    const template = JSON.parse(files['npqs/npqs_visual_sample_draw/inspect-goods/task_template.json']) as {
      read: unknown
    }
    expect(template.read).toEqual({ roles: [] })
  })

  it('refuses an id that exists, naming the file', async () => {
    const { ws } = await open()
    const steps = createTaskSteps({
      bundle: 'npqs',
      macro,
      id: 'npqs-visual-sample-draw--review',
      folder: 'x/y',
      type: 'APPLICATION',
      title: 't',
    })
    await expect(prepareChain(ws, steps)).rejects.toMatchObject({ code: 'duplicate_artifact' })
  })
})

describe('createStepSteps', () => {
  it('writes the descriptor prefill, and leaves out an empty output namespace', async () => {
    const { ws } = await open()
    const entry = findEntry(ws.plugins, 'AUTH_API_CALL') ?? null
    const [part] = await prepareChain(
      ws,
      createStepSteps({
        bundle: 'npqs',
        id: 's',
        path: 'x/s.json',
        taskType: 'AUTH_API_CALL',
        outputNamespace: '',
        entry,
      }),
    )
    const text = part.writes.find((w) => w.path === 'npqs/x/s.json')?.text ?? ''
    expect(JSON.parse(text)).toEqual({
      id: 's',
      task_type: 'AUTH_API_CALL',
      plugin_properties: { service_id: 'tnsw', path: '/api/v1/callbacks/{callbackToken}' },
    })
  })

  it('writes empty plugin_properties for a task type with no descriptor, and refuses a listed path', async () => {
    const { ws } = await open()
    const [part] = await prepareChain(
      ws,
      createStepSteps({
        bundle: 'npqs',
        id: 's',
        path: 'x/s.json',
        taskType: 'CUSTOM',
        outputNamespace: 'n',
        entry: null,
      }),
    )
    expect((JSON.parse(part.writes[0].text) as { plugin_properties: unknown }).plugin_properties).toEqual({})
    await expect(
      prepareChain(
        ws,
        createStepSteps({
          bundle: 'npqs',
          id: 's2',
          path: 'npqs_visual_sample_draw/officer_review.json',
          taskType: 'CUSTOM',
          outputNamespace: '',
          entry: null,
        }),
      ),
    ).rejects.toMatchObject({ code: 'exists' })
  })
})
