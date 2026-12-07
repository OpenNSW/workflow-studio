// @vitest-environment node
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { link } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFsStore, etagOfBytes, type FsStore } from './fsStore.ts'
import { execFileSync } from 'node:child_process'

let actual: typeof import('node:fs/promises')

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>()
  return { ...original, link: vi.fn(original.link) }
})

let base: string
let root: string
let store: FsStore

const MANIFEST = '{ "artifacts": [] }\n'

function file(rel: string, text: string): void {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), text)
}

function etag(text: string): string {
  return `"sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}"`
}

function tree(dir = root, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? tree(join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]))
    .sort()
}

async function failure(p: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await p
  } catch (e) {
    return e as { code: string; message: string }
  }
  throw new Error('expected a failure')
}

beforeEach(async () => {
  actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  base = realpathSync(mkdtempSync(join(tmpdir(), 'fs-store-')))
  root = join(base, 'ws')
  mkdirSync(root)
  file('b/manifest.json', MANIFEST)
  file('b/a.json', '{ "id": "a" }\n')
  store = createFsStore(root)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('listBundles', () => {
  it('lists real top-level directories with a regular manifest.json, sorted', async () => {
    file('z/manifest.json', '{}')
    file('m/other.json', '{}')
    file('.hidden/manifest.json', '{}')
    file('top-level.json', '{}')
    mkdirSync(join(root, 'sub-without-manifest'))
    symlinkSync(join(root, 'z'), join(root, 'linked'))
    expect(await store.listBundles()).toEqual(['b', 'z'])
  })

  it('is empty for an empty workspace', async () => {
    const empty = join(base, 'empty')
    mkdirSync(empty)
    expect(await createFsStore(empty).listBundles()).toEqual([])
  })
})

describe('listDescriptorFiles', () => {
  it('is empty without a plugins directory', async () => {
    expect(await store.listDescriptorFiles()).toEqual([])
  })

  it('lists plugins/<name>.json entries, sorted, skipping hidden and non-JSON names and subdirectory contents', async () => {
    file('plugins/B.json', '{}')
    file('plugins/A.json', '{}')
    file('plugins/.hidden.json', '{}')
    file('plugins/notes.txt', 'x')
    file('plugins/sub/C.json', '{}')
    file('b/plugins/D.json', '{}')
    expect(await store.listDescriptorFiles()).toEqual(['plugins/A.json', 'plugins/B.json'])
  })

  it('still lists an entry that is not a regular file, and reading it fails', async () => {
    mkdirSync(join(root, 'plugins/dir.json'), { recursive: true })
    expect(await store.listDescriptorFiles()).toEqual(['plugins/dir.json'])
    expect((await store.read(['plugins/dir.json']))[0]).toMatchObject({ ok: false })
  })

  it('fails with not_a_directory when plugins is a file or a symlink', async () => {
    file('plugins', 'x')
    await expect(store.listDescriptorFiles()).rejects.toMatchObject({ code: 'not_a_directory' })
    rmSync(join(root, 'plugins'))
    mkdirSync(join(base, 'elsewhere'))
    symlinkSync(join(base, 'elsewhere'), join(root, 'plugins'))
    await expect(store.listDescriptorFiles()).rejects.toMatchObject({ code: 'not_a_directory' })
  })

  it('reads a descriptor with no bundle, and refuses one larger than 256 KB', async () => {
    file('plugins/A.json', '{}')
    expect((await store.read(['plugins/A.json']))[0]).toMatchObject({ ok: true, text: '{}' })
    file('plugins/Big.json', ' '.repeat(256 * 1024 + 1))
    expect((await store.read(['plugins/Big.json']))[0]).toMatchObject({ ok: false, code: 'too_large' })
  })

  it('refuses to write under plugins/', async () => {
    await expect(
      store.applyChange({ writes: [{ path: 'plugins/A.json', text: '{}', ifMatch: null }], summary: 's' }),
    ).rejects.toMatchObject({ code: 'path_not_allowed' })
  })
})

describe('read', () => {
  it('returns exact text and a sha256 etag', async () => {
    const [r] = await store.read(['b/a.json'])
    expect(r).toEqual({ path: 'b/a.json', ok: true, text: '{ "id": "a" }\n', etag: etag('{ "id": "a" }\n') })
  })

  it('keeps a leading BOM and CRLF as they are', async () => {
    file('b/bom.json', '﻿{}\r\n')
    const [r] = await store.read(['b/bom.json'])
    expect(r).toMatchObject({ ok: true, text: '﻿{}\r\n' })
  })

  it('reports not_found with the file path in the message', async () => {
    const [r] = await store.read(['b/missing.json'])
    expect(r).toEqual({
      path: 'b/missing.json',
      ok: false,
      code: 'not_found',
      message: 'file not found: b/missing.json',
    })
  })

  it('reports not_a_file for a directory and for a symlink inside the root', async () => {
    mkdirSync(join(root, 'b/dir.json'))
    symlinkSync(join(root, 'b/a.json'), join(root, 'b/alias.json'))
    const results = await store.read(['b/dir.json', 'b/alias.json'])
    expect(results.map((r) => !r.ok && r.code)).toEqual(['not_a_file', 'not_a_file'])
  })

  it('reports too_large above the cap and not_utf8 for invalid bytes', async () => {
    const small = createFsStore(root, { maxFileBytes: 10 })
    file('b/big.json', '{ "id": "this is long" }')
    expect((await small.read(['b/big.json']))[0]).toMatchObject({ ok: false, code: 'too_large' })
    writeFileSync(join(root, 'b/bad.json'), Buffer.from([0x7b, 0xff, 0xfe, 0x7d]))
    expect((await store.read(['b/bad.json']))[0]).toMatchObject({ ok: false, code: 'not_utf8' })
  })

  it('reports permission_denied for an unreadable file', async () => {
    file('b/locked.json', '{}')
    chmodSync(join(root, 'b/locked.json'), 0o000)
    const [r] = await store.read(['b/locked.json'])
    chmodSync(join(root, 'b/locked.json'), 0o644)
    if (process.getuid?.() === 0) return
    expect(r).toMatchObject({ ok: false, code: 'permission_denied' })
  })

  it('answers each path on its own: policy refusals do not fail the batch', async () => {
    const results = await store.read(['../outside.json', 'b/a.json', 'b/boto3/__init__.py'])
    expect(results.map((r) => (r.ok ? 'ok' : r.code))).toEqual(['outside_workspace', 'ok', 'path_not_allowed'])
  })

  it('reads .prettierrc up to 64 KB and refuses a symlink or a larger file', async () => {
    writeFileSync(join(root, '.prettierrc'), '{ "printWidth": 100 }')
    expect((await store.read(['.prettierrc']))[0]).toMatchObject({ ok: true, text: '{ "printWidth": 100 }' })
    writeFileSync(join(root, '.prettierrc'), ' '.repeat(64 * 1024 + 1))
    expect((await store.read(['.prettierrc']))[0]).toMatchObject({ ok: false, code: 'too_large' })
    rmSync(join(root, '.prettierrc'))
    writeFileSync(join(base, 'rc'), '{}')
    symlinkSync(join(base, 'rc'), join(root, '.prettierrc'))
    expect((await store.read(['.prettierrc']))[0]).toMatchObject({ ok: false, code: 'not_a_file' })
  })

  it('refuses more than 5000 paths', async () => {
    const paths = Array.from({ length: 5001 }, (_, i) => `b/${i}.json`)
    expect((await failure(store.read(paths))).code).toBe('bad_request')
  })
})

describe('applyChange', () => {
  it('replaces a file when the etag matches, and returns the new etags', async () => {
    const result = await store.applyChange({
      writes: [{ path: 'b/a.json', text: '{ "id": "a2" }\n', ifMatch: etag('{ "id": "a" }\n') }],
      summary: 's',
    })
    expect(readFileSync(join(root, 'b/a.json'), 'utf8')).toBe('{ "id": "a2" }\n')
    expect(result).toEqual({ files: [{ path: 'b/a.json', etag: etag('{ "id": "a2" }\n') }], revision: null })
    expect(tree()).toEqual(['b/a.json', 'b/manifest.json'])
  })

  it('keeps the file mode of a replaced file', async () => {
    chmodSync(join(root, 'b/a.json'), 0o640)
    await store.applyChange({
      writes: [{ path: 'b/a.json', text: '{}\n', ifMatch: etag('{ "id": "a" }\n') }],
      summary: 's',
    })
    expect(statSync(join(root, 'b/a.json')).mode & 0o777).toBe(0o640)
  })

  it('creates a file and missing directories', async () => {
    await store.applyChange({ writes: [{ path: 'b/new/deep/x.json', text: '{}\n', ifMatch: null }], summary: 's' })
    expect(readFileSync(join(root, 'b/new/deep/x.json'), 'utf8')).toBe('{}\n')
  })

  it('applies a file and its manifest together', async () => {
    await store.applyChange({
      writes: [
        { path: 'b/new/w.json', text: '{ "id": "w" }\n', ifMatch: null },
        { path: 'b/manifest.json', text: '{ "artifacts": [1] }\n', ifMatch: etag(MANIFEST) },
      ],
      summary: 's',
    })
    expect(tree()).toEqual(['b/a.json', 'b/manifest.json', 'b/new/w.json'])
    expect(readFileSync(join(root, 'b/manifest.json'), 'utf8')).toBe('{ "artifacts": [1] }\n')
  })

  it('starts a bundle and writes a layout file beside a listed workflow', async () => {
    await store.applyChange({ writes: [{ path: 'demo/manifest.json', text: MANIFEST, ifMatch: null }], summary: 's' })
    expect(tree()).toContain('demo/manifest.json')
    file(
      'b/manifest.json',
      JSON.stringify({ artifacts: [{ id: 'w', kind: 'workflow', version: '', path: 'f/w.json' }] }),
    )
    file('b/f/w.json', '{}')
    await store.applyChange({ writes: [{ path: 'b/f/.layout/w.layout', text: '{}\n', ifMatch: null }], summary: 's' })
    expect(readFileSync(join(root, 'b/f/.layout/w.layout'), 'utf8')).toBe('{}\n')
  })

  it('answers conflict on a changed etag, and exists for ifMatch null on an existing file; nothing is written', async () => {
    const before = tree()
    expect(
      (
        await failure(
          store.applyChange({
            writes: [
              { path: 'b/new.json', text: '{}\n', ifMatch: null },
              { path: 'b/a.json', text: '{}\n', ifMatch: etag('stale') },
            ],
            summary: 's',
          }),
        )
      ).code,
    ).toBe('conflict')
    expect(
      (await failure(store.applyChange({ writes: [{ path: 'b/a.json', text: '{}', ifMatch: null }], summary: 's' })))
        .code,
    ).toBe('exists')
    expect(
      (
        await failure(
          store.applyChange({ writes: [{ path: 'b/gone.json', text: '{}', ifMatch: etag('x') }], summary: 's' }),
        )
      ).code,
    ).toBe('conflict')
    expect(tree()).toEqual(before)
    expect(readFileSync(join(root, 'b/a.json'), 'utf8')).toBe('{ "id": "a" }\n')
  })

  it('creates no directory when a later write fails its check', async () => {
    await failure(
      store.applyChange({
        writes: [
          { path: 'b/newdir/x.json', text: '{}', ifMatch: null },
          { path: 'b/a.json', text: '{}', ifMatch: etag('stale') },
        ],
        summary: 's',
      }),
    )
    expect(existsSync(join(root, 'b/newdir'))).toBe(false)
  })

  it('refuses outside, non-artifact and dot paths without touching the disk', async () => {
    const before = tree()
    for (const [path, code] of [
      ['../outside.json', 'outside_workspace'],
      ['b/boto3/__init__.py', 'path_not_allowed'],
      ['b/.git/x.json', 'path_not_allowed'],
    ]) {
      expect(
        (await failure(store.applyChange({ writes: [{ path, text: '{}', ifMatch: null }], summary: 's' }))).code,
      ).toBe(code)
    }
    expect(tree()).toEqual(before)
    expect(existsSync(join(base, 'outside.json'))).toBe(false)
  })

  it('answers not_a_directory for a write under an existing file, and leaves nothing behind', async () => {
    const e = await failure(
      store.applyChange({ writes: [{ path: 'b/a.json/c/x.json', text: '{}', ifMatch: null }], summary: 's' }),
    )
    expect(e.code).toBe('not_a_directory')
    expect(tree()).toEqual(['b/a.json', 'b/manifest.json'])
  })

  it('answers bad_request for an empty change, repeated paths, or a path under another', async () => {
    const code = async (writes: { path: string; text: string; ifMatch: string | null }[]) =>
      (await failure(store.applyChange({ writes, summary: 's' }))).code
    expect(await code([])).toBe('bad_request')
    expect(
      await code([
        { path: 'b/x.json', text: '{}', ifMatch: null },
        { path: 'b/x.json', text: '{}', ifMatch: null },
      ]),
    ).toBe('bad_request')
    expect(
      await code([
        { path: 'b/x.json', text: '{}', ifMatch: null },
        { path: 'b/x.json/y.json', text: '{}', ifMatch: null },
      ]),
    ).toBe('bad_request')
  })

  it('answers too_large for a body above the cap', async () => {
    const small = createFsStore(root, { maxFileBytes: 4 })
    const e = await failure(
      small.applyChange({ writes: [{ path: 'b/x.json', text: '12345', ifMatch: null }], summary: 's' }),
    )
    expect(e.code).toBe('too_large')
  })

  it('rolls back every file and directory when a later write fails', async () => {
    const before = tree()
    const original = readFileSync(join(root, 'b/a.json'), 'utf8')
    // The last write goes into a read-only directory, which the checks accept and the write then fails in.
    mkdirSync(join(root, 'b/blocked'), { mode: 0o755 })
    const failing = createFsStore(root)
    chmodSync(join(root, 'b/blocked'), 0o500)
    try {
      const e = await failure(
        failing.applyChange({
          writes: [
            { path: 'b/a.json', text: '{ "id": "changed" }\n', ifMatch: etag(original) },
            { path: 'b/fresh/x.json', text: '{}\n', ifMatch: null },
            { path: 'b/blocked/y.json', text: '{}\n', ifMatch: null },
          ],
          summary: 's',
        }),
      )
      if (process.getuid?.() === 0) return
      expect(e.code).toBe('permission_denied')
      expect(readFileSync(join(root, 'b/a.json'), 'utf8')).toBe(original)
      expect(existsSync(join(root, 'b/fresh'))).toBe(false)
      expect(tree().filter((p) => !p.startsWith('b/blocked'))).toEqual(before)
      expect(tree().some((p) => p.includes('studio-tmp'))).toBe(false)
    } finally {
      chmodSync(join(root, 'b/blocked'), 0o755)
    }
  })

  it('sweeps stale temporary files in the target directory, and keeps fresh ones and other names', async () => {
    const stale = join(root, 'b/.a.json.studio-tmp-0123456789abcdef')
    const fresh = join(root, 'b/.a.json.studio-tmp-fedcba9876543210')
    const other = join(root, 'b/.keep.txt')
    for (const p of [stale, fresh, other]) writeFileSync(p, 'x')
    const old = new Date(Date.now() - 11 * 60 * 1000)
    utimesSync(stale, old, old)
    utimesSync(other, old, old)
    await store.applyChange({
      writes: [{ path: 'b/a.json', text: '{}\n', ifMatch: etag('{ "id": "a" }\n') }],
      summary: 's',
    })
    expect(existsSync(stale)).toBe(false)
    expect(existsSync(fresh)).toBe(true)
    expect(existsSync(other)).toBe(true)
  })
})

describe('etagOfBytes', () => {
  it('is "sha256:" and the hex digest', () => {
    expect(etagOfBytes(Buffer.from('abc'))).toBe(etag('abc'))
  })
})

describe('applyChange under concurrency and races', () => {
  it('runs concurrent changes one at a time: the second sees the first and answers conflict', async () => {
    const old = '{ "id": "a" }\n'
    const write = (text: string) => ({ writes: [{ path: 'b/a.json', text, ifMatch: etag(old) }], summary: 's' })
    const results = await Promise.allSettled([
      store.applyChange(write('{ "id": "one" }\n')),
      store.applyChange(write('{ "id": "two" }\n')),
    ])
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
    expect((results[1] as PromiseRejectedResult).reason).toMatchObject({ code: 'conflict' })
    expect(readFileSync(join(root, 'b/a.json'), 'utf8')).toBe('{ "id": "one" }\n')
  })

  it('keeps accepting changes after one fails', async () => {
    await failure(store.applyChange({ writes: [{ path: 'b/a.json', text: '{}', ifMatch: etag('x') }], summary: 's' }))
    await store.applyChange({ writes: [{ path: 'b/ok.json', text: '{}\n', ifMatch: null }], summary: 's' })
    expect(existsSync(join(root, 'b/ok.json'))).toBe(true)
  })

  /** Makes the next `link` see `theirs` at the target first, as a file created after the change was checked. */
  function raceOnLink(target: string, theirs: string, failWith?: string): void {
    vi.mocked(link).mockImplementationOnce(async (existing, newPath) => {
      writeFileSync(target, theirs)
      if (failWith) throw Object.assign(new Error('no hard links'), { code: failWith })
      return actual.link(existing, newPath)
    })
  }

  it('does not replace a file that appears after the check, and leaves it alone on rollback', async () => {
    const target = join(root, 'b/race.json')
    raceOnLink(target, '{ "theirs": 1 }\n')
    const e = await failure(
      store.applyChange({
        writes: [
          { path: 'b/new-dir/x.json', text: '{}\n', ifMatch: null },
          { path: 'b/race.json', text: '{ "mine": 1 }\n', ifMatch: null },
        ],
        summary: 's',
      }),
    )
    expect(e.code).toBe('exists')
    expect(readFileSync(target, 'utf8')).toBe('{ "theirs": 1 }\n')
    // the first write and the directory it created are rolled back; no temporary file is left
    expect(existsSync(join(root, 'b/new-dir'))).toBe(false)
    expect(tree()).toEqual(['b/a.json', 'b/manifest.json', 'b/race.json'])
  })

  it('creates a new file with an exclusive write when the file system has no hard links', async () => {
    vi.mocked(link).mockRejectedValueOnce(Object.assign(new Error('not supported'), { code: 'ENOTSUP' }))
    await store.applyChange({ writes: [{ path: 'b/plain.json', text: '{ "id": 1 }\n', ifMatch: null }], summary: 's' })
    expect(readFileSync(join(root, 'b/plain.json'), 'utf8')).toBe('{ "id": 1 }\n')
    expect(tree()).toEqual(['b/a.json', 'b/manifest.json', 'b/plain.json'])
  })

  it.each(['EPERM', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS'])('falls back on %s too', async (code) => {
    vi.mocked(link).mockRejectedValueOnce(Object.assign(new Error('x'), { code }))
    await store.applyChange({ writes: [{ path: 'b/plain.json', text: '{}\n', ifMatch: null }], summary: 's' })
    expect(existsSync(join(root, 'b/plain.json'))).toBe(true)
  })

  it('keeps the no-overwrite rule on the fallback path', async () => {
    const target = join(root, 'b/race.json')
    raceOnLink(target, '{ "theirs": 1 }\n', 'EPERM')
    const e = await failure(
      store.applyChange({ writes: [{ path: 'b/race.json', text: '{ "mine": 1 }\n', ifMatch: null }], summary: 's' }),
    )
    expect(e.code).toBe('exists')
    expect(readFileSync(target, 'utf8')).toBe('{ "theirs": 1 }\n')
    expect(tree()).toEqual(['b/a.json', 'b/manifest.json', 'b/race.json'])
  })

  it('reports other link failures by their cause', async () => {
    vi.mocked(link).mockRejectedValueOnce(Object.assign(new Error('full'), { code: 'ENOSPC' }))
    const e = await failure(
      store.applyChange({ writes: [{ path: 'b/x.json', text: '{}\n', ifMatch: null }], summary: 's' }),
    )
    expect(e.code).toBe('disk_full')
    expect(existsSync(join(root, 'b/x.json'))).toBe(false)
  })

  it('reading a FIFO answers not_a_file instead of blocking', async () => {
    execFileSync('mkfifo', [join(root, 'b/pipe.json')])
    const [r] = await store.read(['b/pipe.json'])
    expect(r).toMatchObject({ ok: false, code: 'not_a_file' })
  })
})
