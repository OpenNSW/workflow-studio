// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  checkPathShape,
  checkReadablePath,
  checkWritablePath,
  isArtifactFileName,
  isDescriptorPath,
  isListedWorkflow,
  layoutPathFor,
  workflowPathForLayout,
  overlappingPaths,
  workspaceLevelFile,
} from './paths'

describe('checkPathShape', () => {
  it('accepts a relative POSIX path and returns its segments', () => {
    expect(checkPathShape('npqs/a/workflow.json')).toEqual({ ok: true, segments: ['npqs', 'a', 'workflow.json'] })
  })

  it.each([
    ['backslash', 'npqs\\a.json'],
    ['NUL', 'npqs/a\0.json'],
    ['empty', ''],
    ['empty segment', 'npqs//a.json'],
    ['trailing slash', 'npqs/a/'],
    ['dot segment', 'npqs/./a.json'],
    ['dotdot segment', 'npqs/../a.json'],
    ['absolute', '/etc/passwd'],
  ])('refuses %s as outside the workspace', (_name, path) => {
    const result = checkPathShape(path)
    expect(result).toMatchObject({ ok: false, code: 'outside_workspace' })
  })
})

describe('isArtifactFileName', () => {
  it('matches the four artifact extensions on the last segment', () => {
    for (const n of ['a.json', 'x/a.gohtml', 'x/a.html', 'x/a.md']) expect(isArtifactFileName(n)).toBe(true)
  })

  it('is case sensitive and refuses other extensions', () => {
    for (const n of ['a.JSON', 'a.py', 'a.sh', 'dir.json/a', 'a']) expect(isArtifactFileName(n)).toBe(false)
  })
})

describe('layout paths', () => {
  it('maps a workflow path to its layout path and back', () => {
    const layout = layoutPathFor('npqs/flow/workflow.json')
    expect(layout).toBe('npqs/flow/.layout/workflow.layout')
    expect(workflowPathForLayout(layout as string)).toBe('npqs/flow/workflow.json')
  })

  it('has no layout for a path that is not a .json file in a directory', () => {
    expect(layoutPathFor('npqs/flow/page.gohtml')).toBeNull()
    expect(layoutPathFor('workflow.json')).toBeNull()
    expect(layoutPathFor('npqs/.json')).toBeNull()
    expect(layoutPathFor('../x/workflow.json')).toBeNull()
  })

  it('requires .layout to be exactly the second-to-last segment and the name not to start with a dot', () => {
    expect(workflowPathForLayout('npqs/.layout/a.layout')).toBe('npqs/a.json')
    expect(workflowPathForLayout('npqs/.layout/x/a.layout')).toBeNull()
    expect(workflowPathForLayout('npqs/layout/a.layout')).toBeNull()
    expect(workflowPathForLayout('npqs/.layout/.a.layout')).toBeNull()
    expect(workflowPathForLayout('npqs/.layout/a.json')).toBeNull()
    expect(workflowPathForLayout('.layout/a.layout')).toBeNull()
    expect(workflowPathForLayout('npqs/.layout/.layout')).toBeNull()
  })
})

describe('checkWritablePath', () => {
  it('accepts artifact files inside a bundle and well-formed layout paths', () => {
    expect(checkWritablePath('npqs/a/workflow.json').ok).toBe(true)
    expect(checkWritablePath('npqs/a/page.gohtml').ok).toBe(true)
    expect(checkWritablePath('npqs/a/.layout/workflow.layout').ok).toBe(true)
  })

  it('refuses other file types', () => {
    for (const p of ['npqs/boto3/__init__.py', 'npqs/x.sh', 'npqs/a.JSON']) {
      expect(checkWritablePath(p)).toMatchObject({ ok: false, code: 'path_not_allowed' })
    }
  })

  it('refuses a path outside any bundle', () => {
    expect(checkWritablePath('manifest.json')).toMatchObject({ ok: false, code: 'path_not_allowed' })
  })

  it('refuses a dot segment except in a layout path', () => {
    expect(checkWritablePath('npqs/.hidden/a.json')).toMatchObject({ ok: false, code: 'path_not_allowed' })
    expect(checkWritablePath('.git/config.json')).toMatchObject({ ok: false, code: 'path_not_allowed' })
    expect(checkWritablePath('npqs/.a/.layout/w.layout')).toMatchObject({ ok: false, code: 'path_not_allowed' })
    expect(checkWritablePath('npqs/.layout/.w.layout')).toMatchObject({ ok: false, code: 'path_not_allowed' })
    expect(checkWritablePath('npqs/a/.layout/x/w.layout')).toMatchObject({ ok: false, code: 'path_not_allowed' })
  })

  it('passes a shape failure through', () => {
    expect(checkWritablePath('../x/a.json')).toMatchObject({ ok: false, code: 'outside_workspace' })
  })
})

describe('checkReadablePath', () => {
  it('reads .prettierrc but never writes it', () => {
    expect(checkReadablePath('.prettierrc').ok).toBe(true)
    expect(checkWritablePath('.prettierrc').ok).toBe(false)
  })

  it('applies the writable rules to every other path', () => {
    expect(checkReadablePath('npqs/a.json').ok).toBe(true)
    expect(checkReadablePath('npqs/.prettierrc').ok).toBe(false)
    expect(checkReadablePath('.prettierrc.json').ok).toBe(false)
  })
})

describe('overlappingPaths', () => {
  it('is null for distinct paths, including a shared prefix that is not a directory', () => {
    expect(overlappingPaths([])).toBeNull()
    expect(overlappingPaths(['b/a.json', 'b/b.json', 'b/a.json.bak'])).toBeNull()
    expect(overlappingPaths(['b/a', 'b/ab/c.json'])).toBeNull()
  })

  it('reports a repeated path', () => {
    expect(overlappingPaths(['b/a.json', 'b/b.json', 'b/a.json'])).toEqual(['b/a.json', 'b/a.json'])
  })

  it('reports a path with another beneath it, in either order', () => {
    expect(overlappingPaths(['b/a.json', 'b/a.json/c.json'])).toEqual(['b/a.json', 'b/a.json/c.json'])
    expect(overlappingPaths(['b/a.json/c.json', 'b/a.json'])).toEqual(['b/a.json/c.json', 'b/a.json'])
  })
})

describe('isDescriptorPath', () => {
  it('accepts plugins/<name>.json', () => {
    expect(isDescriptorPath('plugins/MY_CALL.json')).toBe(true)
  })

  it.each([
    'plugins/.json',
    'plugins/.hidden.json',
    'plugins/a.txt',
    'plugins/sub/a.json',
    'plugins',
    'b/plugins/a.json',
    'Plugins/a.json',
  ])('refuses %s', (path) => {
    expect(isDescriptorPath(path)).toBe(false)
  })
})

describe('workspaceLevelFile', () => {
  it('names .prettierrc and descriptors with their size limits', () => {
    expect(workspaceLevelFile('.prettierrc')).toMatchObject({ label: '.prettierrc', maxBytes: 64 * 1024 })
    expect(workspaceLevelFile('plugins/A.json')).toMatchObject({ maxBytes: 256 * 1024 })
  })

  it('is undefined for anything else', () => {
    expect(workspaceLevelFile('b/a.json')).toBeUndefined()
    expect(workspaceLevelFile('npqs/.prettierrc')).toBeUndefined()
    expect(workspaceLevelFile('plugins/a.txt')).toBeUndefined()
  })
})

describe('plugins/ paths', () => {
  it('are readable when they are descriptor paths', () => {
    expect(checkReadablePath('plugins/A.json')).toEqual({ ok: true, segments: ['plugins', 'A.json'] })
  })

  it('are never writable, whatever their name', () => {
    for (const path of ['plugins/A.json', 'plugins/manifest.json', 'plugins/sub/x.json']) {
      expect(checkWritablePath(path), path).toMatchObject({ ok: false, code: 'path_not_allowed' })
    }
  })

  it('are not readable unless they are descriptor paths', () => {
    expect(checkReadablePath('plugins/sub/x.json')).toMatchObject({ ok: false, code: 'path_not_allowed' })
  })

  it('keep the shape rules on a read', () => {
    expect(checkReadablePath('plugins/../a.json')).toMatchObject({ ok: false, code: 'outside_workspace' })
  })
})

describe('isListedWorkflow', () => {
  const rows = (...r: unknown[]) => JSON.stringify({ artifacts: r })
  const row = { id: 'w', kind: 'workflow', path: 'f/w.json' }

  it('lists a workflow row whose path joins to the workflow path', () => {
    expect(isListedWorkflow(rows(row), 'b/f/w.json')).toBe(true)
  })

  it('lists nothing for a missing, unparsable or arrayless manifest', () => {
    expect(isListedWorkflow(null, 'b/f/w.json')).toBe(false)
    expect(isListedWorkflow('{', 'b/f/w.json')).toBe(false)
    expect(isListedWorkflow('{"artifacts":{}}', 'b/f/w.json')).toBe(false)
    expect(isListedWorkflow('null', 'b/f/w.json')).toBe(false)
  })

  it('needs the workflow kind and the same bundle path', () => {
    expect(isListedWorkflow(rows({ ...row, kind: 'task_template' }), 'b/f/w.json')).toBe(false)
    expect(isListedWorkflow(rows(row), 'b/g/w.json')).toBe(false)
    expect(isListedWorkflow(rows(null, 4, { kind: 'workflow', path: 3 }, row), 'b/f/w.json')).toBe(true)
  })
})
