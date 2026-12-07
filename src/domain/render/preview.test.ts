import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@/domain/json/parse'
import { projectorChoices, previewRenderState, previewStates, stateChoices } from '@/domain/render/preview'
import { summarizeRenderConfig, type RenderSummary } from '@/domain/renderSummary'
import { buildReferenceIndex } from '@/domain/references'
import { findArtifact } from '@/domain/workspace'
import { loadFixture } from '@/test/acceptance/canvasApp'

const summaryOf = (value: JsonValue) => summarizeRenderConfig(value) as RenderSummary

const base = {
  sections: {
    b: { projector: 'RAW', visibleWhen: { states: ['pending_user'], requireClaim: 'me' } },
    a: {
      projector: 'FORM',
      title: 'A',
      handles: [{ command: 'go', label: 'Go' }, { command: 'nope', label: 'No' }, 5],
    },
    c: { visibleWhen: { states: [] } },
    d: { visibleWhen: 'raw' },
  },
  states: { PENDING_USER: { actions: [{ command: 'go' }] } },
}

describe('previewRenderState', () => {
  it('shows visible sections sorted, keeps claim and raw conditions, and filters handles by the state actions', () => {
    const p = previewRenderState(summaryOf(base), 'PENDING_USER')
    if (!p.ok) throw new Error(p.message)
    expect(p.sections.map((s) => s.key)).toEqual(['a', 'b', 'c', 'd'])
    expect(p.sections[0].handles).toEqual([{ command: 'go', label: 'Go', element: null }])
    expect(p.sections[1].needsClaim).toBe('me')
  })

  it('matches visibleWhen case-insensitively but looks the state up exactly', () => {
    const p = previewRenderState(summaryOf(base), 'pending_user')
    if (!p.ok) throw new Error(p.message)
    expect(p.sections.map((s) => s.key)).toContain('b')
    expect(p.sections.every((s) => s.handles.length === 0)).toBe(true)
  })

  it('hides a section that names other states', () => {
    const p = previewRenderState(summaryOf(base), 'COMPLETED')
    if (!p.ok) throw new Error(p.message)
    expect(p.sections.map((s) => s.key)).toEqual(['a', 'c', 'd'])
  })

  it('reports a list, a missing, a malformed or an unsupported layout as core fails to render it', () => {
    const withOrder = (order: JsonValue, layouts?: JsonValue) =>
      summaryOf({ ...base, ...(layouts ? { layouts } : {}), states: { S: { order } } })
    // A list is not a layout reference: core can't decode it, so the whole render fails.
    expect(previewRenderState(withOrder(['d', 'a']), 'S')).toMatchObject({ ok: false })
    expect(previewRenderState(withOrder({ $ref: '#/layouts/x' }), 'S')).toMatchObject({ ok: false })
    expect(previewRenderState(withOrder({ $ref: '#/layouts/x' }, { x: 'no' }), 'S')).toMatchObject({ ok: false })
    expect(previewRenderState(withOrder({ $ref: 'elsewhere' }), 'S')).toMatchObject({ ok: false })
    expect(previewRenderState(withOrder(5), 'S')).toMatchObject({ ok: false })
    const viaRef = previewRenderState(withOrder({ $ref: '#/layouts/x' }, { x: ['d'] }), 'S')
    expect(viaRef.ok && viaRef.sections[0].key).toBe('d')
  })

  it('shows nothing for sections that are not an object', () => {
    expect(previewRenderState(summaryOf({ sections: 3 }), 'S')).toEqual({ ok: true, sections: [] })
  })
})

describe('choices', () => {
  it('projectorChoices lists core first, then others used in the workspace, sorted', async () => {
    const { workspace } = await loadFixture('workspace-npqs', (files) => {
      const path = 'npqs/npqs_visual_sample_draw/render.json'
      const v = JSON.parse(files[path]) as { sections: Record<string, Record<string, unknown>> }
      v.sections.status_message.projector = 'HOST_ONLY'
      files[path] = JSON.stringify(v, null, 2)
    })
    expect(projectorChoices(workspace)).toEqual(['FORM', 'MARKDOWN', 'RAW', 'PAYMENT', 'HOST_ONLY'])
  })

  it('stateChoices lists task states first, then the config states, without repeats', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const render = findArtifact(workspace, {
      bundle: 'npqs',
      kind: 'generic_template',
      id: 'npqs-visual-sample-draw--review:render',
    })
    if (render?.model?.kind !== 'generic_template') throw new Error('no render config')
    const summary = summaryOf({
      ...(render.model.value as object),
      states: { CUSTOM: { actions: [] }, PENDING_USER: {} },
    })
    const choices = stateChoices(workspace, buildReferenceIndex(workspace), render.ref, summary)
    expect(choices.slice(0, 3)).toEqual(['STARTING', 'STARTING_STEP', 'PENDING_USER'])
    expect(choices).toContain('CUSTOM')
    expect(new Set(choices).size).toBe(choices.length)
  })
})

describe('previewStates', () => {
  it('keeps the states where a section shows, in order', () => {
    const summary = summaryOf({
      sections: { a: { visibleWhen: { states: ['DONE', 'OPEN'] } } },
    })
    expect(previewStates(summary, ['NEW', 'OPEN', 'DONE'])).toEqual(['OPEN', 'DONE'])
  })

  it('keeps a state core fails to render', () => {
    const summary = summaryOf({
      sections: { a: { visibleWhen: { states: ['OPEN'] } } },
      states: { BAD: { order: { $ref: '#/layouts/nope' } } },
    })
    expect(previewStates(summary, ['OPEN', 'BAD', 'NEW'])).toEqual(['OPEN', 'BAD'])
  })

  it('is empty when no section ever shows', () => {
    expect(previewStates(summaryOf({ sections: {} }), ['OPEN'])).toEqual([])
  })
})
