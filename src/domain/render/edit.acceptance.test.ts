// Acceptance tests for #6 (edit task templates and render configs), unit layer: render config section edits and a
// lossless save of what the editor doesn't edit.
// Fixture: test/fixtures/acceptance/workspace-npqs-apply/tnsw/npqs/1-apply/render.json (see SOURCES.md there), with
// members added in memory per case.
import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@/domain/json/parse'
import { setAt } from '@/domain/json/edit'
import { addSection, renameSection } from '@/domain/render/edit'
import { createMemoryStore } from '@/domain/memoryStore'
import { StudioError } from '@/domain/storage'
import { findArtifact, openWorkspace, prepareArtifactSave } from '@/domain/workspace'
import { changedLines, fixtureFiles, prettierJson } from '@/test/acceptance/fixtureFiles'

type Obj = { [k: string]: JsonValue }

const RENDER = 'tnsw/npqs/1-apply/render.json'
const REF = { bundle: 'tnsw', kind: 'generic_template', id: 'npqs-apply-phyto-cert:render', version: '' }
const MAIN = ['assessment_outcome', 'status_awaiting', 'review_history', 'submission_form']

/** Rebuilds `obj` with `key: value` inserted after `after` (or appended when `after` is null). */
function insertAfter(obj: Obj, after: string | null, key: string, value: JsonValue): Obj {
  const out: Obj = {}
  if (after === null) Object.assign(out, obj, { [key]: value })
  else
    for (const [k, v] of Object.entries(obj)) {
      out[k] = v
      if (k === after) out[key] = value
    }
  return out
}

/**
 * AT-7's value: the fixture's render config with `layouts.main` (after `files`) and `states.PENDING_USER.order` (before
 * `actions`) added.
 */
function at7Value(): Obj {
  const value = JSON.parse(fixtureFiles('workspace-npqs-apply')[RENDER]) as Obj
  const withLayouts = insertAfter(value, 'files', 'layouts', { main: MAIN })
  const states = withLayouts.states as Obj
  const pending = states.PENDING_USER as Obj
  return { ...withLayouts, states: { ...states, PENDING_USER: { order: { $ref: '#/layouts/main' }, ...pending } } }
}

/** AT-N1's value: AT-7's plus `x_future` (top level, last) and `x_hint` on `submission_form` (last). */
function n1Value(): Obj {
  const value = at7Value()
  const sections = value.sections as Obj
  const submission = { ...(sections.submission_form as Obj), x_hint: true }
  return insertAfter({ ...value, sections: { ...sections, submission_form: submission } }, null, 'x_future', { a: [1] })
}

describe('AT-7: add and rename sections', () => {
  it('AT-7: review_history → history in place and in layouts.main; notes appended; order, files and title unchanged', () => {
    const config = at7Value()
    const snapshot = structuredClone(config)
    const renamed = renameSection(config, 'review_history', 'history')
    const next = addSection(renamed, 'notes', { projector: 'MARKDOWN', templateId: 'npqs-apply-phyto-cert--status' })

    const sections = next.sections as Obj
    expect(Object.keys(sections)).toEqual([
      'assessment_outcome',
      'status_awaiting',
      'history',
      'submission_form',
      'notes',
    ])
    expect(sections.history).toEqual((config.sections as Obj).review_history)
    expect(sections.notes).toEqual({ projector: 'MARKDOWN', templateId: 'npqs-apply-phyto-cert--status' })
    expect((next.layouts as Obj).main).toEqual(['assessment_outcome', 'status_awaiting', 'history', 'submission_form'])
    expect(((next.states as Obj).PENDING_USER as Obj).order).toEqual({ $ref: '#/layouts/main' })
    expect(next.states).toEqual(config.states)
    expect(next.files).toEqual(config.files)
    expect(next.title).toBe(config.title)
    expect(Object.keys(next)).toEqual(Object.keys(config))
    // The edits return copies; the input is untouched.
    expect(config).toEqual(snapshot)
  })

  it('Design: an empty or duplicate section key is refused with invalid_value', () => {
    const config = at7Value()
    const code = (f: () => unknown) => {
      try {
        f()
      } catch (e) {
        return e instanceof StudioError ? e.code : 'not a StudioError'
      }
      return 'no error'
    }
    expect(code(() => renameSection(config, 'review_history', 'status_awaiting'))).toBe('invalid_value')
    expect(code(() => renameSection(config, 'review_history', ''))).toBe('invalid_value')
    expect(code(() => addSection(config, 'submission_form', { projector: 'RAW' }))).toBe('invalid_value')
    expect(code(() => addSection(config, '', { projector: 'RAW' }))).toBe('invalid_value')
  })
})

describe('AT-N1: what the editor doesn’t edit survives', () => {
  it('AT-N1: a title edit saved keeps layouts, order, x_future and x_hint unchanged and in place', async () => {
    const value = n1Value()
    // A Prettier-clean file (studio .prettierrc, print width 120) holding AT-N1's value.
    const text = await prettierJson(JSON.stringify(value, null, 2))
    const files = { ...fixtureFiles('workspace-npqs-apply'), [RENDER]: text }
    const store = createMemoryStore(files)
    const ws = await openWorkspace(store)
    const artifact = findArtifact(ws, REF)
    expect(artifact?.loadError).toBeNull()
    if (artifact?.model?.kind !== 'generic_template') throw new Error('render config did not load')
    const loaded = artifact.model.value

    const next = setAt(loaded, ['title'], 'Renamed application', loaded)
    const part = await prepareArtifactSave(ws, REF, next)
    expect(part.writes.map((w) => w.path)).toEqual([RENDER])
    const out = part.writes[0].text

    const saved = JSON.parse(out) as Obj
    expect(saved.title).toBe('Renamed application')
    expect(Object.keys(saved)).toEqual(Object.keys(value))
    expect(saved.layouts).toEqual(value.layouts)
    expect(saved.states).toEqual(value.states)
    expect(Object.keys((saved.states as Obj).PENDING_USER as Obj)).toEqual(['order', 'actions'])
    expect(saved.x_future).toEqual({ a: [1] })
    const submission = (saved.sections as Obj).submission_form as Obj
    expect(submission.x_hint).toBe(true)
    expect(Object.keys(submission)).toEqual(Object.keys((value.sections as Obj).submission_form as Obj))
    expect(saved.sections).toEqual(value.sections)
    // Only the title line changes.
    expect(changedLines(text, out)).toBe(1)
  })
})
