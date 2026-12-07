// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prepareNewWorkspace, resolveRoot } from './rootPolicy.ts'

let home: string
let studioRoot: string
const options = () => ({ homeDir: home, studioRoot })

function file(path: string, text = '{}'): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

function bundle(root: string, name: string): void {
  file(join(root, name, 'manifest.json'), '{ "artifacts": [] }\n')
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p
    return 'ok'
  } catch (e) {
    return (e as { code?: string }).code ?? String(e)
  }
}

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'root-policy-')))
  studioRoot = join(home, 'studio')
  mkdirSync(studioRoot)
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('resolveRoot', () => {
  it('uses a directory that holds bundles as the root, with no bundle selected', async () => {
    const root = join(home, 'ws')
    bundle(root, 'npqs')
    await expect(resolveRoot(root, options())).resolves.toEqual({ root, selectedBundle: null })
  })

  it('opens the root and selects the bundle when the path is a bundle or below it', async () => {
    const root = join(home, 'ws')
    bundle(root, 'npqs')
    file(join(root, 'npqs/flow/workflow.json'))
    await expect(resolveRoot(join(root, 'npqs'), options())).resolves.toEqual({ root, selectedBundle: 'npqs' })
    await expect(resolveRoot(join(root, 'npqs/flow'), options())).resolves.toEqual({ root, selectedBundle: 'npqs' })
    await expect(resolveRoot(join(root, 'npqs/flow/workflow.json'), options())).resolves.toEqual({
      root,
      selectedBundle: 'npqs',
    })
  })

  it('prefers the git root, even above a nearer directory that has bundles', async () => {
    const repo = join(home, 'repo')
    bundle(repo, 'npqs')
    bundle(join(repo, 'nested'), 'inner')
    execFileSync('git', ['init', '-q', repo])
    await expect(resolveRoot(join(repo, 'nested/inner'), options())).resolves.toEqual({
      root: repo,
      selectedBundle: null,
    })
  })

  it('treats a .git file (worktree or submodule) as a git root', async () => {
    const repo = join(home, 'repo')
    bundle(repo, 'npqs')
    file(join(repo, '.git'), 'gitdir: /elsewhere\n')
    await expect(resolveRoot(join(repo, 'npqs'), options())).resolves.toMatchObject({ root: repo })
  })

  it('refuses a git repository with no bundle at its top', async () => {
    const repo = join(home, 'repo')
    bundle(join(repo, 'deep'), 'npqs')
    execFileSync('git', ['init', '-q', repo])
    await expect(code(resolveRoot(join(repo, 'deep/npqs'), options()))).resolves.toBe('no_bundles')
  })

  it('answers no_bundles when nothing above has bundles', async () => {
    mkdirSync(join(home, 'empty/sub'), { recursive: true })
    await expect(code(resolveRoot(join(home, 'empty/sub'), options()))).resolves.toBe('no_bundles')
  })

  it('requires an absolute path', async () => {
    await expect(code(resolveRoot('relative/path', options()))).resolves.toBe('bad_request')
  })

  it('answers not_found for a missing path', async () => {
    await expect(code(resolveRoot(join(home, 'missing'), options()))).resolves.toBe('not_found')
  })

  it('refuses `/`, the home directory and its ancestors', async () => {
    await expect(code(resolveRoot('/', options()))).resolves.toBe('root_not_allowed')
    await expect(code(resolveRoot(home, options()))).resolves.toBe('root_not_allowed')
    await expect(code(resolveRoot(dirname(home), options()))).resolves.toBe('root_not_allowed')
  })

  it('refuses a root inside a dot directory', async () => {
    const root = join(home, '.hidden/ws')
    bundle(root, 'npqs')
    await expect(code(resolveRoot(root, options()))).resolves.toBe('root_not_allowed')
  })

  it('refuses the studio repository and anything inside it', async () => {
    bundle(studioRoot, 'npqs')
    await expect(code(resolveRoot(studioRoot, options()))).resolves.toBe('root_not_allowed')
    file(join(studioRoot, 'npqs/x/y.json'))
    await expect(code(resolveRoot(join(studioRoot, 'npqs/x'), options()))).resolves.toBe('root_not_allowed')
  })

  it('refuses a root that holds manifest.json or sits below a directory that does', async () => {
    const outer = join(home, 'outer')
    file(join(outer, 'manifest.json'), '{ "artifacts": [] }')
    bundle(outer, 'inner')
    await expect(code(resolveRoot(join(outer, 'inner'), options()))).resolves.toBe('root_not_allowed')
  })

  it('resolves symlinks before judging the path', async () => {
    const root = join(home, 'ws')
    bundle(root, 'npqs')
    symlinkSync(root, join(home, 'link'))
    await expect(resolveRoot(join(home, 'link/npqs'), options())).resolves.toEqual({ root, selectedBundle: 'npqs' })
  })

  it('selects no bundle when the first segment below the root is not one', async () => {
    const root = join(home, 'ws')
    bundle(root, 'npqs')
    mkdirSync(join(root, 'docs'))
    await expect(resolveRoot(join(root, 'docs'), options())).resolves.toEqual({ root, selectedBundle: null })
  })
})

const asRoot = process.getuid?.() === 0

describe('resolveRoot with unreadable directories', () => {
  it.skipIf(asRoot)('goes on past an ancestor it cannot read', async () => {
    const root = join(home, 'a/b/ws')
    bundle(root, 'npqs')
    chmodSync(join(home, 'a'), 0o311)
    try {
      await expect(resolveRoot(join(root, 'npqs'), options())).resolves.toEqual({ root, selectedBundle: 'npqs' })
    } finally {
      chmodSync(join(home, 'a'), 0o755)
    }
  })

  it.skipIf(asRoot)('answers permission_denied when the requested path itself cannot be reached', async () => {
    mkdirSync(join(home, 'locked/inner'), { recursive: true })
    chmodSync(join(home, 'locked'), 0o000)
    try {
      await expect(code(resolveRoot(join(home, 'locked/inner'), options()))).resolves.toBe('permission_denied')
    } finally {
      chmodSync(join(home, 'locked'), 0o755)
    }
  })
})

describe('prepareNewWorkspace', () => {
  it('creates the directory when the parent exists', async () => {
    const dir = join(home, 'fresh')
    await expect(prepareNewWorkspace(dir, options())).resolves.toEqual({ root: dir, selectedBundle: null })
    expect(realpathSync(dir)).toBe(dir)
  })

  it('accepts an existing empty directory, or one with only dot entries', async () => {
    const empty = join(home, 'empty')
    mkdirSync(empty)
    await expect(prepareNewWorkspace(empty, options())).resolves.toMatchObject({ root: empty })
    const dots = join(home, 'dots')
    mkdirSync(dots)
    writeFileSync(join(dots, '.DS_Store'), '')
    await expect(prepareNewWorkspace(dots, options())).resolves.toMatchObject({ root: dots })
  })

  it('refuses a directory with other entries, and a file', async () => {
    const full = join(home, 'full')
    file(join(full, 'a.txt'))
    await expect(code(prepareNewWorkspace(full, options()))).resolves.toBe('not_empty')
    file(join(home, 'plain.txt'))
    await expect(code(prepareNewWorkspace(join(home, 'plain.txt'), options()))).resolves.toBe('not_empty')
  })

  it('needs an absolute path and an existing parent', async () => {
    await expect(code(prepareNewWorkspace('rel', options()))).resolves.toBe('bad_request')
    await expect(code(prepareNewWorkspace(join(home, 'no/such/parent'), options()))).resolves.toBe('not_found')
  })

  it('refuses a directory inside a git repository, or one that holds .git', async () => {
    const repo = join(home, 'repo')
    mkdirSync(repo)
    execFileSync('git', ['init', '-q', repo])
    await expect(code(prepareNewWorkspace(join(repo, 'sub'), options()))).resolves.toBe('root_not_allowed')
    await expect(code(prepareNewWorkspace(repo, options()))).resolves.toBe('root_not_allowed')
  })

  it('applies the root rules: `/`, home, the studio repository, dot directories', async () => {
    await expect(code(prepareNewWorkspace('/', options()))).resolves.toBe('root_not_allowed')
    await expect(code(prepareNewWorkspace(home, options()))).resolves.toBe('root_not_allowed')
    await expect(code(prepareNewWorkspace(studioRoot, options()))).resolves.toBe('root_not_allowed')
    mkdirSync(join(home, '.dot'))
    await expect(code(prepareNewWorkspace(join(home, '.dot/ws'), options()))).resolves.toBe('root_not_allowed')
  })

  it('does not create the directory when a rule refuses it', async () => {
    const dir = join(studioRoot, 'new')
    await expect(code(prepareNewWorkspace(dir, options()))).resolves.toBe('root_not_allowed')
    await expect(code(resolveRoot(dir, options()))).resolves.toBe('not_found')
  })
})
