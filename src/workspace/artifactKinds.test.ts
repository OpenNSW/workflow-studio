import { describe, expect, it } from 'vitest'
import type { Artifact } from '@/domain/artifacts/types'
import type { Bundle } from '@/domain/workspace'
import {
  categoryLabel,
  categoryOf,
  groupByCategory,
  isOpenable,
  notOpenableReason,
  searchArtifacts,
  shownTab,
  tabLabel,
  tabOf,
  tabsOf,
} from '@/workspace/artifactKinds'

function artifact(kind: string, id: string, model: Artifact['model'] = null, rowPath = `${id}.json`): Artifact {
  return {
    ref: { bundle: 'b', kind, id, version: '' },
    path: `b/${rowPath}`,
    rowPath,
    model,
    loadError: null,
    warnings: [],
    problems: [],
    source: null,
  }
}

const generic = (id: string, shape: 'render_config' | 'form' | 'markdown' | 'notification' | 'unknown') =>
  artifact('generic_template', id, { kind: 'generic_template', shape, value: {} })

const bundle = (name: string, artifacts: Artifact[]): Bundle => ({ name, artifacts, manifestError: null }) as Bundle

describe('categoryOf and categoryLabel', () => {
  it('names each kind in plain words, plural', () => {
    expect(categoryLabel(categoryOf(artifact('workflow', 'w')))).toBe('Workflows')
    expect(categoryLabel(categoryOf(artifact('task_template', 't')))).toBe('Task templates')
    expect(categoryLabel(categoryOf(artifact('subtask_template', 's')))).toBe('Step templates')
    expect(categoryLabel(categoryOf(artifact('static_data', 'd')))).toBe('Static data')
    expect(categoryLabel(categoryOf(artifact('html_template', 'h')))).toBe('HTML templates')
    expect(categoryLabel(categoryOf(artifact('', '')))).toBe('Invalid rows')
  })

  it('sorts a generic template by its shape, and one that didn’t load as an other template', () => {
    expect(categoryLabel(categoryOf(generic('r', 'render_config')))).toBe('Render configs')
    expect(categoryLabel(categoryOf(generic('f', 'form')))).toBe('Forms')
    expect(categoryLabel(categoryOf(generic('m', 'markdown')))).toBe('Markdown templates')
    expect(categoryLabel(categoryOf(generic('n', 'notification')))).toBe('Notification templates')
    expect(categoryLabel(categoryOf(generic('u', 'unknown')))).toBe('Other templates')
    expect(categoryLabel(categoryOf(artifact('generic_template', 'x')))).toBe('Other templates')
  })

  it('keeps the name of a kind the studio doesn’t know', () => {
    expect(categoryOf(artifact('zzz_custom', 'z'))).toBe('custom:zzz_custom')
    expect(categoryLabel('custom:zzz_custom')).toBe('zzz_custom')
  })
})

describe('tabs and what opens', () => {
  it('gives the five kinds the studio shows a tab each and puts the rest under Other files', () => {
    expect(tabOf('workflow')).toBe('workflow')
    expect(tabOf('subtask_template')).toBe('subtask_template')
    expect(tabOf('render_config')).toBe('render_config')
    expect(tabOf('form')).toBe('form')
    expect(tabLabel('form')).toBe('Forms')
    expect(tabOf('markdown')).toBe('other')
    expect(tabOf('custom:x')).toBe('other')
    expect(tabLabel('other')).toBe('Other files')
    expect(tabLabel('subtask_template')).toBe('Step templates')
  })

  it('opens workflows, task and step templates, render configs and forms, and nothing else', () => {
    expect(isOpenable(artifact('workflow', 'w'))).toBe(true)
    expect(isOpenable(artifact('task_template', 't'))).toBe(true)
    expect(isOpenable(artifact('subtask_template', 's'))).toBe(true)
    expect(isOpenable(generic('r', 'render_config'))).toBe(true)
    expect(isOpenable(generic('f', 'form'))).toBe(true)
    expect(isOpenable(generic('m', 'markdown'))).toBe(false)
    expect(isOpenable(artifact('generic_template', 'broken'))).toBe(false)
    expect(isOpenable(artifact('static_data', 'd'))).toBe(false)
    expect(isOpenable(artifact('', ''))).toBe(false)
  })

  it('says why a row doesn’t open', () => {
    expect(notOpenableReason('markdown')).toMatch(/preview of the render configs/)
    expect(notOpenableReason('invalid')).toMatch(/TNSW skips it/)
    expect(notOpenableReason('static_data')).toMatch(/no screen/)
  })

  it('counts the non-empty tabs in order and picks the one asked for, else the first', () => {
    const b = bundle('b', [
      generic('m', 'markdown'),
      generic('f', 'form'),
      artifact('subtask_template', 's'),
      artifact('workflow', 'w'),
    ])
    expect(tabsOf(b)).toEqual([
      { tab: 'workflow', count: 1 },
      { tab: 'subtask_template', count: 1 },
      { tab: 'form', count: 1 },
      { tab: 'other', count: 1 },
    ])
    expect(shownTab(b, 'subtask_template')).toBe('subtask_template')
    expect(shownTab(b, 'render_config')).toBe('workflow')
    expect(shownTab(b, undefined)).toBe('workflow')
    expect(shownTab(bundle('e', []), 'workflow')).toBeNull()
  })

  it('groups by category in the list’s order, a custom kind before invalid rows', () => {
    const groups = groupByCategory([
      artifact('', ''),
      artifact('zzz', 'z'),
      artifact('static_data', 'd'),
      generic('f', 'form'),
      generic('m', 'markdown'),
    ])
    expect(groups.map((g) => g.category)).toEqual(['form', 'markdown', 'static_data', 'custom:zzz', 'invalid'])
  })
})

describe('searchArtifacts', () => {
  const titles = new Map<string, string>([['w-export', 'Export Permit']])
  const titleOf = (a: Artifact): string => titles.get(a.ref.id) ?? ''
  const bundles = [
    bundle('tnsw', [
      artifact('workflow', 'w-export', null, 'trade/w.json'),
      artifact('subtask_template', 'cert-step', null, 'trade/s.json'),
      generic('cert-form', 'form'),
    ]),
    bundle('npqs', [artifact('task_template', 'npqs-cert', null, 'phyto/t.json')]),
  ]

  it('finds every word in the id, the title or the process folder, ignoring case', () => {
    expect(searchArtifacts(bundles, titleOf, 'PERMIT').flatMap((g) => g.hits.map((h) => h.artifact.ref.id))).toEqual([
      'w-export',
    ])
    expect(searchArtifacts(bundles, titleOf, 'trade').flatMap((g) => g.hits.map((h) => h.artifact.ref.id))).toEqual([
      'w-export',
      'cert-step',
    ])
    expect(searchArtifacts(bundles, titleOf, 'phyto cert')).toHaveLength(1)
  })

  it('groups hits by bundle, then by category in the list’s order, with the hit’s title', () => {
    const groups = searchArtifacts(bundles, titleOf, 'cert')
    expect(groups.map((g) => [g.bundle, g.category, g.hits.length])).toEqual([
      ['tnsw', 'subtask_template', 1],
      ['tnsw', 'form', 1],
      ['npqs', 'task_template', 1],
    ])
    expect(searchArtifacts(bundles, titleOf, 'export')[0].hits[0].title).toBe('Export Permit')
  })

  it('finds nothing for a blank query or no match', () => {
    expect(searchArtifacts(bundles, titleOf, '   ')).toEqual([])
    expect(searchArtifacts(bundles, titleOf, 'nothing like it')).toEqual([])
  })
})
