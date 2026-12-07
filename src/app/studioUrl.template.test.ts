import { describe, expect, it } from 'vitest'
import { formatStudioUrl, parseStudioUrl, stackToUrl, urlToStack } from '@/app/studioUrl'
import { backTo, breadcrumbTrail, openView, viewFor, viewKey, type StudioView } from '@/workspace/viewStack'
import { loadFixture } from '@/test/acceptance/canvasApp'

const REF = { bundle: 'npqs', kind: 'generic_template', id: 'npqs-visual-sample-draw--review:render', version: '' }
const VIEW: StudioView = { screen: 'template', ref: REF }

describe('the template view in the address', () => {
  it('writes the artifact id as `art` and its kind as `kind`', () => {
    const url = formatStudioUrl(stackToUrl([{ screen: 'workspace' }, VIEW], '/root'), '/')
    expect(url).toBe('/?workspace=%2Froot#/b=npqs;art=npqs-visual-sample-draw--review%3Arender;kind=generic_template')
  })

  it('reads it back into the same stack', async () => {
    const { workspace } = await loadFixture('workspace-npqs')
    const url = formatStudioUrl(stackToUrl([{ screen: 'workspace' }, VIEW], '/root'), '/')
    const [search, hash] = url.slice(1).split('#')
    const parsed = parseStudioUrl({ search, hash: `#${hash}` })
    expect(urlToStack(parsed, workspace)).toEqual([{ screen: 'workspace' }, VIEW])
  })

  it('keeps a version', () => {
    const state = parseStudioUrl({ search: '', hash: '#/b=npqs;art=x;kind=task_template;v=2' })
    expect(state.entries).toEqual([
      { screen: 'template', bundle: 'npqs', id: 'x', kind: 'task_template', version: '2' },
    ])
  })

  it('ends the stack at an entry with `art` and no `kind`, or with an empty id', () => {
    expect(parseStudioUrl({ search: '', hash: '#/b=npqs;art=x' }).entries).toEqual([])
    expect(parseStudioUrl({ search: '', hash: '#/b=npqs;art=;kind=task_template' }).entries).toEqual([])
  })

  it('lets `w` or `t` win over a stray `art`', () => {
    const state = parseStudioUrl({ search: '', hash: '#/b=npqs;w=wf;art=x;kind=workflow' })
    expect(state.entries.map((e) => e.screen)).toEqual(['workflow'])
  })
})

describe('the template view in the stack', () => {
  it('has a key of its own per artifact, and viewFor ignores an origin', () => {
    expect(viewFor({ screen: 'template', ref: REF }, { workflow: REF, nodeId: 'n' })).toEqual(VIEW)
    expect(viewKey(VIEW)).not.toBe(viewKey({ screen: 'workflow', ref: REF }))
    expect(viewKey(VIEW)).toBe(viewKey({ screen: 'template', ref: { ...REF } }))
  })

  it('is a crumb labelled by the artifact id, and goes back like any view', () => {
    const stack = openView([{ screen: 'workspace' }], VIEW)
    expect(breadcrumbTrail(stack).map((c) => c.label)).toEqual(['npqs', REF.id])
    expect(backTo(stack, 0)).toEqual([{ screen: 'workspace' }])
  })
})
