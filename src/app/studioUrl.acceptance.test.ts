// Acceptance tests for #21a, unit layer: the URL codec that keeps the view stack, each view's selection and its panel
// tab in the address (AT-1's restore), and the view-stack helpers it uses.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), for urlToStack's lookups.
import { describe, expect, it } from 'vitest'
import type { ArtifactRef } from '@/domain/artifacts/types'
import {
  formatStudioUrl,
  parseStudioUrl,
  stackToUrl,
  urlToStack,
  type StudioUrlState,
  type UrlEntry,
} from '@/app/studioUrl'
import { setViewState, tabAfterSelection, type ArtifactView, type StudioView } from '@/workspace/viewStack'
import { loadFixture, ROOT } from '@/test/acceptance/canvasApp'

const MACRO: ArtifactRef = { bundle: 'npqs', kind: 'workflow', id: 'npqs_visual_sample_draw', version: '' }
const TEMPLATE = 'npqs-visual-sample-draw--review'

const macroEntry: UrlEntry = {
  screen: 'workflow',
  bundle: 'npqs',
  id: 'npqs_visual_sample_draw',
  version: '',
  selection: { element: 'node', index: 1, id: 'review_application' },
  tab: 'selection',
}
const taskEntry: UrlEntry = {
  screen: 'task',
  bundle: 'npqs',
  id: TEMPLATE,
  version: '',
  from: 'review_application',
  selection: { element: 'node', index: 1, id: 'userform' },
  tab: 'selection',
}

/** A `location`-like pair from a URL string such as formatStudioUrl returns. */
function locationOf(url: string): { search: string; hash: string; pathname: string } {
  const u = new URL(url, 'http://localhost')
  return { search: u.search, hash: u.hash, pathname: u.pathname }
}

const roundTrip = (state: StudioUrlState): StudioUrlState => parseStudioUrl(locationOf(formatStudioUrl(state, '/')))

describe('Design: the URL codec', () => {
  it('a workspace, a workflow and a task view drilled from its node round trip', () => {
    const state: StudioUrlState = { workspace: ROOT, entries: [macroEntry, taskEntry] }
    expect(roundTrip(state)).toEqual(state)
  })

  it('the hash names each view by key=value pairs joined by ";", one entry per "/"', () => {
    const url = formatStudioUrl({ workspace: ROOT, entries: [macroEntry, taskEntry] }, '/')
    const { pathname, search, hash } = locationOf(url)
    expect(pathname).toBe('/')
    expect(new URLSearchParams(search).get('workspace')).toBe(ROOT)
    expect(hash.startsWith('#/')).toBe(true)
    const entries = hash.slice(2).split('/')
    expect(entries).toHaveLength(2)
    const pairs = entries.map((e) => new Map(e.split(';').map((p) => p.split('=') as [string, string])))
    expect(Object.fromEntries(pairs[0])).toEqual({
      b: 'npqs',
      w: 'npqs_visual_sample_draw',
      sel: 'n1.review_application',
      tab: 'selection',
    })
    expect(Object.fromEntries(pairs[1])).toEqual({
      b: 'npqs',
      t: TEMPLATE,
      from: 'review_application',
      sel: 'n1.userform',
      tab: 'selection',
    })
  })

  it('a version, task kinds other than task_template, an edge selection and odd characters round trip', () => {
    const entries: UrlEntry[] = [
      {
        screen: 'workflow',
        bundle: 'b/with;odd=chars',
        id: 'id with spaces/and#hash',
        version: '2.0',
        selection: { element: 'edge', index: 4, id: 'e.4;x' },
        tab: 'add',
      },
      {
        screen: 'task',
        bundle: 'npqs',
        id: 'x',
        version: '',
        kinds: ['task_template', 'subtask_template'],
        tab: 'task',
      },
    ]
    const state: StudioUrlState = { workspace: '/home/a b/ws#1', entries }
    expect(roundTrip(state)).toEqual(state)
    const hash = locationOf(formatStudioUrl(state, '/')).hash
    expect(hash).toContain('v=2.0')
    expect(hash).toContain(`k=${encodeURIComponent('task_template,subtask_template')}`)
  })

  it('an empty version, kinds of exactly task_template and no selection or tab are left out of the hash', () => {
    const hash = locationOf(
      formatStudioUrl(
        {
          workspace: ROOT,
          entries: [{ screen: 'task', bundle: 'npqs', id: TEMPLATE, version: '', kinds: ['task_template'] }],
        },
        '/',
      ),
    ).hash
    expect(hash).toBe(`#/b=npqs;t=${encodeURIComponent(TEMPLATE)}`)
  })

  it('no entries and no workspace parse from a bare URL; parsing never throws', () => {
    expect(parseStudioUrl({ search: '', hash: '' })).toEqual({ workspace: null, entries: [] })
    for (const hash of ['#', '#/', '#/%E0%A4%A', '#/b=%', '#////', '#/=;=;=', '#/sel=n1.x']) {
      expect(() => parseStudioUrl({ search: '?workspace=%E0%A4%A', hash }), hash).not.toThrow()
    }
  })

  it('a malformed entry ends the stack there; the entries before it are kept', () => {
    const good = '#/b=npqs;w=npqs_visual_sample_draw;sel=n1.review_application'
    for (const bad of ['w=missing_bundle', 'b=npqs', 'b=npqs;w=a;t=b', 'b=npqs;w=a;sel=q1.x', 'b=npqs;w=%E0%A4%A']) {
      const parsed = parseStudioUrl({
        search: `?workspace=${encodeURIComponent(ROOT)}`,
        hash: `${good}/${bad}/b=npqs;w=z`,
      })
      expect(
        parsed.entries.map((e) => e.id),
        bad,
      ).toEqual(['npqs_visual_sample_draw'])
    }
  })

  it('an unknown key is ignored', () => {
    const parsed = parseStudioUrl({ search: '', hash: '#/b=npqs;zz=1;w=npqs_visual_sample_draw;art=later' })
    expect(parsed.entries).toEqual([{ screen: 'workflow', bundle: 'npqs', id: 'npqs_visual_sample_draw', version: '' }])
  })

  it('stackToUrl and urlToStack round trip a stack; a task view’s origin is the workflow below it', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const stack: StudioView[] = [
      { screen: 'workspace' },
      {
        screen: 'workflow',
        ref: MACRO,
        selection: { element: 'node', index: 1, id: 'review_application' },
        tab: 'selection',
      },
      {
        screen: 'task',
        bundle: 'npqs',
        templateId: TEMPLATE,
        kinds: ['task_template'],
        from: { workflow: MACRO, nodeId: 'review_application' },
        selection: { element: 'node', index: 1, id: 'userform' },
        tab: 'selection',
      },
    ]
    const state = stackToUrl(stack, ROOT)
    expect(state).toEqual({ workspace: ROOT, entries: [macroEntry, taskEntry] })
    expect(urlToStack(state, workspace)).toEqual(stack)
    expect(urlToStack({ workspace: ROOT, entries: [] }, workspace)).toEqual([{ screen: 'workspace' }])
  })

  it('urlToStack keeps an entry whose artifact is gone, so its view shows the not-found text', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const stack = urlToStack(
      { workspace: ROOT, entries: [{ screen: 'workflow', bundle: 'npqs', id: 'gone', version: '' }] },
      workspace,
    )
    expect(stack).toEqual([{ screen: 'workspace' }, { screen: 'workflow', ref: { ...MACRO, id: 'gone' } }])
  })
})

describe('Design: view state in the stack', () => {
  const task: ArtifactView = { screen: 'task', bundle: 'npqs', templateId: TEMPLATE, kinds: ['task_template'] }
  const workflow: ArtifactView = { screen: 'workflow', ref: MACRO }
  const picked = { element: 'node' as const, index: 1, id: 'userform' }

  it('tabAfterSelection: a newly chosen element opens Selection; clearing it goes back to Task in a task view', () => {
    expect(tabAfterSelection(task, picked)).toBe('selection')
    expect(tabAfterSelection(workflow, picked)).toBe('selection')
    expect(tabAfterSelection({ ...task, selection: picked, tab: 'selection' }, null)).toBe('task')
    expect(tabAfterSelection({ ...workflow, selection: picked, tab: 'selection' }, null)).toBe('selection')
  })

  it('tabAfterSelection: the same selection keeps the view’s tab', () => {
    expect(tabAfterSelection({ ...task, selection: picked, tab: 'add' }, { ...picked })).toBe('add')
    expect(tabAfterSelection({ ...workflow, tab: 'add' }, null)).toBe('add')
  })

  it('setViewState patches the view at a depth and nothing else', () => {
    const stack: StudioView[] = [{ screen: 'workspace' }, workflow, task]
    const next = setViewState(stack, 2, { selection: picked, tab: 'selection' })
    expect(next[2]).toEqual({ ...task, selection: picked, tab: 'selection' })
    expect(next[1]).toBe(workflow)
    expect(setViewState(stack, 1, { tab: 'add' })[1]).toEqual({ ...workflow, tab: 'add' })
    expect(setViewState(stack, 0, { tab: 'add' })).toEqual(stack)
    expect(setViewState(stack, 7, { tab: 'add' })).toEqual(stack)
  })
})
