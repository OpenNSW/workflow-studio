// @vitest-environment node
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkReadPath, checkWriteTarget } from './pathPolicy.ts'

let base: string
let root: string

function file(rel: string, text = '{}'): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), text)
}

const MANIFEST = JSON.stringify({
  artifacts: [{ id: 'wf', kind: 'workflow', version: '', path: 'flow/workflow.json' }],
})

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p
    return 'ok'
  } catch (e) {
    return (e as { code?: string }).code ?? String(e)
  }
}

const write = (path: string, ifMatch: string | null = null) => ({ path, text: '{}', ifMatch })

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'path-policy-')))
  root = join(base, 'ws')
  mkdirSync(root)
  file('b/manifest.json', MANIFEST)
  file('b/flow/workflow.json')
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('checkReadPath for descriptors', () => {
  it('accepts plugins/<name>.json without a bundle, existing or not', async () => {
    file('plugins/A.json')
    await expect(checkReadPath(root, 'plugins/A.json')).resolves.toBe(join(root, 'plugins/A.json'))
    await expect(checkReadPath(root, 'plugins/Missing.json')).resolves.toBe(join(root, 'plugins/Missing.json'))
  })

  it('refuses a plugins directory that is a symlink inside the root as path_not_allowed', async () => {
    file('real/A.json')
    symlinkSync(join(root, 'real'), join(root, 'plugins'))
    expect(await code(checkReadPath(root, 'plugins/A.json'))).toBe('path_not_allowed')
  })

  it('refuses a plugins directory that is a symlink out of the root as outside_workspace', async () => {
    mkdirSync(join(base, 'out'))
    writeFileSync(join(base, 'out/A.json'), '{}')
    symlinkSync(join(base, 'out'), join(root, 'plugins'))
    expect(await code(checkReadPath(root, 'plugins/A.json'))).toBe('outside_workspace')
  })

  it('refuses a path under plugins/ that is not a descriptor path', async () => {
    expect(await code(checkReadPath(root, 'plugins/sub/A.json'))).toBe('path_not_allowed')
  })

  it('refuses to write under plugins/', async () => {
    expect(await code(checkWriteTarget(root, write('plugins/A.json')))).toBe('path_not_allowed')
  })
})

describe('checkReadPath', () => {
  it('accepts an artifact file in a bundle, existing or not', async () => {
    await expect(checkReadPath(root, 'b/flow/workflow.json')).resolves.toBe(join(root, 'b/flow/workflow.json'))
    await expect(checkReadPath(root, 'b/missing.json')).resolves.toBe(join(root, 'b/missing.json'))
  })

  it('accepts the exact path .prettierrc', async () => {
    await expect(checkReadPath(root, '.prettierrc')).resolves.toBe(join(root, '.prettierrc'))
  })

  it.each([
    ['../outside.json', 'outside_workspace'],
    ['/etc/passwd', 'outside_workspace'],
    ['b/../../x.json', 'outside_workspace'],
    ['b\\x.json', 'outside_workspace'],
    ['b/boto3/__init__.py', 'path_not_allowed'],
    ['b/.hidden/x.json', 'path_not_allowed'],
    ['.git/config', 'path_not_allowed'],
    ['x.json', 'path_not_allowed'],
    ['.prettierrc.json', 'path_not_allowed'],
  ])('refuses %s as %s', async (path, expected) => {
    await expect(code(checkReadPath(root, path))).resolves.toBe(expected)
  })

  it('refuses a directory that is not a bundle', async () => {
    file('docs/readme.md')
    await expect(code(checkReadPath(root, 'docs/readme.md'))).resolves.toBe('path_not_allowed')
  })

  it('refuses a symlink that leaves the root', async () => {
    writeFileSync(join(base, 'secret.json'), '{}')
    symlinkSync(join(base, 'secret.json'), join(root, 'b/link.json'))
    await expect(code(checkReadPath(root, 'b/link.json'))).resolves.toBe('outside_workspace')
  })

  it('refuses a symlink inside the root that resolves to a path the studio does not use', async () => {
    file('b/.hidden/inner.json')
    symlinkSync(join(root, 'b/.hidden/inner.json'), join(root, 'b/to-hidden.json'))
    await expect(code(checkReadPath(root, 'b/to-hidden.json'))).resolves.toBe('path_not_allowed')
  })

  it('refuses a symlink that leads into another bundle', async () => {
    file('c/manifest.json', '{}')
    file('c/x.json')
    symlinkSync(join(root, 'c/x.json'), join(root, 'b/to-c.json'))
    await expect(code(checkReadPath(root, 'b/to-c.json'))).resolves.toBe('path_not_allowed')
  })

  it('refuses a bundle that is a symlink out of the root', async () => {
    mkdirSync(join(base, 'elsewhere'))
    writeFileSync(join(base, 'elsewhere/manifest.json'), '{}')
    symlinkSync(join(base, 'elsewhere'), join(root, 'linked'))
    await expect(code(checkReadPath(root, 'linked/manifest.json'))).resolves.toBe('outside_workspace')
  })

  it('accepts a layout path beside a listed workflow and refuses one without', async () => {
    await expect(checkReadPath(root, 'b/flow/.layout/workflow.layout')).resolves.toContain('workflow.layout')
    await expect(code(checkReadPath(root, 'b/flow/.layout/ghost.layout'))).resolves.toBe('path_not_allowed')
  })
})

describe('checkWriteTarget', () => {
  it('accepts an update and a new file in a bundle', async () => {
    await expect(checkWriteTarget(root, write('b/flow/workflow.json', '"e"'))).resolves.toBe(
      join(root, 'b/flow/workflow.json'),
    )
    await expect(checkWriteTarget(root, write('b/new/dir/x.json'))).resolves.toBe(join(root, 'b/new/dir/x.json'))
  })

  it.each([
    ['../outside.json', 'outside_workspace'],
    ['b/../../outside.json', 'outside_workspace'],
    ['b/boto3/__init__.py', 'path_not_allowed'],
    ['b/x.txt', 'path_not_allowed'],
    ['b/.hidden/x.json', 'path_not_allowed'],
    ['.prettierrc', 'path_not_allowed'],
    ['x.json', 'path_not_allowed'],
    ['nobundle/x.json', 'path_not_allowed'],
  ])('refuses %s as %s', async (path, expected) => {
    await expect(code(checkWriteTarget(root, write(path)))).resolves.toBe(expected)
  })

  it('starts a bundle with a manifest and ifMatch null, in a missing or empty directory', async () => {
    await expect(checkWriteTarget(root, write('demo/manifest.json'))).resolves.toBe(join(root, 'demo/manifest.json'))
    mkdirSync(join(root, 'empty-bundle'))
    await expect(checkWriteTarget(root, write('empty-bundle/manifest.json'))).resolves.toBeTruthy()
  })

  it('refuses to start a bundle with a bad name, a non-empty directory, or ifMatch set', async () => {
    await expect(code(checkWriteTarget(root, write('Bad Name/manifest.json')))).resolves.toBe('path_not_allowed')
    await expect(code(checkWriteTarget(root, write('-x/manifest.json')))).resolves.toBe('path_not_allowed')
    file('busy/other.json')
    await expect(code(checkWriteTarget(root, write('busy/manifest.json')))).resolves.toBe('path_not_allowed')
    await expect(code(checkWriteTarget(root, write('demo/manifest.json', '"e"')))).resolves.toBe('path_not_allowed')
    await expect(code(checkWriteTarget(root, write('demo/other.json')))).resolves.toBe('path_not_allowed')
  })

  it('accepts a layout file beside a listed workflow and refuses one without', async () => {
    await expect(checkWriteTarget(root, write('b/flow/.layout/workflow.layout'))).resolves.toBeTruthy()
    file('b/flow/other.json')
    await expect(code(checkWriteTarget(root, write('b/flow/.layout/other.layout')))).resolves.toBe('path_not_allowed')
    await expect(code(checkWriteTarget(root, write('b/flow/.layout/ghost.layout')))).resolves.toBe('path_not_allowed')
  })

  it('refuses a layout file when the manifest lists the file with another kind or does not parse', async () => {
    file(
      'b/manifest.json',
      JSON.stringify({ artifacts: [{ id: 'w', kind: 'generic_template', path: 'flow/workflow.json' }] }),
    )
    await expect(code(checkWriteTarget(root, write('b/flow/.layout/workflow.layout')))).resolves.toBe(
      'path_not_allowed',
    )
    file('b/manifest.json', '{ not json')
    await expect(code(checkWriteTarget(root, write('b/flow/.layout/workflow.layout')))).resolves.toBe(
      'path_not_allowed',
    )
  })

  it('refuses a write through a symlinked file or directory, or a dangling link', async () => {
    writeFileSync(join(base, 'target.json'), '{}')
    symlinkSync(join(base, 'target.json'), join(root, 'b/link.json'))
    await expect(code(checkWriteTarget(root, write('b/link.json', '"e"')))).resolves.toBe('outside_workspace')

    symlinkSync(join(base, 'missing.json'), join(root, 'b/dangling.json'))
    await expect(code(checkWriteTarget(root, write('b/dangling.json')))).resolves.toBe('path_not_allowed')

    mkdirSync(join(base, 'outdir'))
    symlinkSync(join(base, 'outdir'), join(root, 'b/dir-link'))
    await expect(code(checkWriteTarget(root, write('b/dir-link/x.json')))).resolves.toBe('outside_workspace')

    file('b/real/x.json')
    symlinkSync(join(root, 'b/real'), join(root, 'b/inner-link'))
    await expect(code(checkWriteTarget(root, write('b/inner-link/x.json', '"e"')))).resolves.toBe('path_not_allowed')
  })

  it('refuses a symlink to a file inside the root with path_not_allowed', async () => {
    symlinkSync(join(root, 'b/flow/workflow.json'), join(root, 'b/alias.json'))
    await expect(code(checkWriteTarget(root, write('b/alias.json', '"e"')))).resolves.toBe('path_not_allowed')
  })
})

describe('checkWriteTarget with a change', () => {
  const layout = write('b/flow/.layout/workflow.layout')
  const EMPTY = JSON.stringify({ artifacts: [] })

  it('checks a layout file against the workflow and manifest the change writes', async () => {
    file('b/manifest.json', EMPTY)
    const change = {
      summary: 's',
      writes: [write('b/flow/workflow.json'), { path: 'b/manifest.json', text: MANIFEST, ifMatch: '"e"' }, layout],
    }
    await expect(code(checkWriteTarget(root, layout, change))).resolves.toBe('ok')
    await expect(code(checkWriteTarget(root, layout))).resolves.toBe('path_not_allowed')
  })

  it('refuses a layout file when the change replaces the listing manifest with one that drops the row', async () => {
    file('b/manifest.json', MANIFEST)
    file('b/flow/workflow.json')
    const change = { summary: 's', writes: [{ path: 'b/manifest.json', text: EMPTY, ifMatch: '"e"' }, layout] }
    await expect(code(checkWriteTarget(root, layout))).resolves.toBe('ok')
    await expect(code(checkWriteTarget(root, layout, change))).resolves.toBe('path_not_allowed')
  })

  it('refuses a layout file when the change writes the workflow but nothing lists it', async () => {
    file('b/manifest.json', EMPTY)
    const change = { summary: 's', writes: [write('b/flow/workflow.json'), layout] }
    await expect(code(checkWriteTarget(root, layout, change))).resolves.toBe('path_not_allowed')
  })
})
