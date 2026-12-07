// Acceptance tests for #6 (edit task templates and render configs), unit layer: a new step's plugin_properties come from
// each top-level property's x-prefill, required or not, and never from `default`.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), for the built-in catalogue; one case adds a
// workspace descriptor in memory.
import { describe, expect, it } from 'vitest'
import { findEntry } from '@/domain/plugins/catalogue'
import { EXTENSION_PHASES, prefillProperties } from '@/domain/templates/step'
import { loadFixture } from '@/test/acceptance/canvasApp'
import { descriptorText, minimalDescriptor } from '@/test/acceptance/pluginFixtures'

async function entry(taskType: string, edit?: (files: Record<string, string>) => void) {
  const { workspace } = await loadFixture('workspace-npqs', edit)
  const e = findEntry(workspace.plugins, taskType)
  expect(e, `catalogue entry ${taskType}`).toBeDefined()
  return e!
}

describe('Decision: prefillProperties uses x-prefill, never default', () => {
  it('Decision: AUTH_API_CALL gives service_id and path (AT-12’s values), in properties order, and no method', async () => {
    const props = prefillProperties(await entry('AUTH_API_CALL'))
    expect(props).toEqual({ service_id: 'tnsw', path: '/api/v1/callbacks/{callbackToken}' })
    expect(Object.keys(props)).toEqual(['service_id', 'path'])
  })

  it('Decision: EXTERNAL_REVIEW gives path, which is not in `required` (x-requiredWhen)', async () => {
    expect(prefillProperties(await entry('EXTERNAL_REVIEW'))).toEqual({ path: '/api/v1/internal/cases/{caseId}/flows' })
  })

  it('Decision: USER_INPUT, with no x-prefill, gives {}', async () => {
    expect(prefillProperties(await entry('USER_INPUT'))).toEqual({})
  })

  it('Decision: a workspace descriptor: every x-prefill, required or not, including false; a default is not written', async () => {
    const descriptor = minimalDescriptor('ACCEPTANCE_PREFILL', {
      type: 'object',
      required: ['with_default'],
      properties: {
        optional_prefill: { type: 'string', 'x-prefill': 'A' },
        with_default: { type: 'string', default: 'B' },
        flag: { type: 'boolean', 'x-prefill': false },
        both: { type: 'string', default: 'D', 'x-prefill': 'P' },
      },
    })
    const e = await entry('ACCEPTANCE_PREFILL', (files) => {
      files['plugins/ACCEPTANCE_PREFILL.json'] = descriptorText(descriptor)
    })
    const props = prefillProperties(e)
    expect(props).toEqual({ optional_prefill: 'A', flag: false, both: 'P' })
    expect(Object.keys(props)).toEqual(['optional_prefill', 'flag', 'both'])
  })
})

describe('Spec: extension phases', () => {
  it('Spec: PRE_RESUME and POST_RESUME', () => {
    expect([...EXTENSION_PHASES]).toEqual(['PRE_RESUME', 'POST_RESUME'])
  })
})
