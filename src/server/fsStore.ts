import { createHash, randomBytes } from 'node:crypto'
import { link, lstat, mkdir, open, readdir, rename, rmdir, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { DESCRIPTOR_DIR, isDescriptorPath, overlappingPaths, workspaceLevelFile } from '../shared/paths.ts'
import { MAX_READ_PATHS, type Change, type ChangeResult, type ReadResult } from '../shared/wire.ts'
import { ApiError, fsApiError } from './errors.ts'
import { checkReadPath, checkWriteTarget } from './pathPolicy.ts'
import { DEFAULT_MAX_FILE_BYTES, readBytes } from './safeRead.ts'

export { DEFAULT_MAX_FILE_BYTES }

const STALE_TEMP_MS = 10 * 60 * 1000
const TEMP_NAME = /^\..+\.studio-tmp-[0-9a-f]{16}$/

export interface FsStore {
  listBundles(): Promise<string[]>
  listDescriptorFiles(): Promise<string[]>
  read(paths: string[]): Promise<ReadResult[]>
  applyChange(change: Change): Promise<ChangeResult>
}

export interface FsStoreOptions {
  maxFileBytes?: number
}

export function etagOfBytes(bytes: Uint8Array): string {
  return `"sha256:${createHash('sha256').update(bytes).digest('hex')}"`
}

function decode(bytes: Buffer, path: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new ApiError('not_utf8', `${path} is not valid UTF-8`, path)
  }
}

interface Planned {
  path: string
  abs: string
  text: string
  ifMatch: string | null
  /** The bytes the file had when the change was checked; null when it didn't exist. */
  before: Buffer | null
  mode: number | undefined
}

interface Applied {
  planned: Planned
  temp: string | null
  /** True once the target holds this change's content. */
  placed: boolean
}

function checkDistinct(change: Change): void {
  const clash = overlappingPaths(change.writes.map((w) => w.path))
  if (clash) {
    throw new ApiError('bad_request', `a change must not write ${clash[0]} and ${clash[1]} together`, clash[0])
  }
}

/** Hard links are refused by some file systems (exFAT, SMB, NFS); those get an exclusive create instead. */
const NO_HARD_LINKS = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS'])

/** The local store over a workspace root, which must be a realpath the caller has already accepted. */
export function createFsStore(root: string, options: FsStoreOptions = {}): FsStore {
  const maxBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES
  let queue: Promise<void> = Promise.resolve()

  async function readOne(path: string): Promise<ReadResult> {
    try {
      const abs = await checkReadPath(root, path)
      const bytes = await readBytes(abs, path, workspaceLevelFile(path)?.maxBytes ?? maxBytes)
      return { path, ok: true, text: decode(bytes, path), etag: etagOfBytes(bytes) }
    } catch (e) {
      const err = fsApiError(e, path)
      return { path, ok: false, code: err.code, message: err.message }
    }
  }

  /** Checks every write and reads what each target holds now. Nothing is written. */
  async function plan(change: Change): Promise<Planned[]> {
    if (change.writes.length === 0) throw new ApiError('bad_request', 'a change needs at least one write')
    checkDistinct(change)
    const planned: Planned[] = []
    for (const write of change.writes) {
      const abs = await checkWriteTarget(root, write, change)
      if (Buffer.byteLength(write.text, 'utf8') > maxBytes) {
        throw new ApiError('too_large', `${write.path} is larger than ${maxBytes} bytes`, write.path)
      }
      const info = await lstat(abs).catch((e: unknown) => {
        const errno = (e as { code?: unknown }).code
        if (errno === 'ENOENT') return null
        if (errno === 'ENOTDIR')
          throw new ApiError('not_a_directory', `a parent of ${write.path} is a file`, write.path)
        throw fsApiError(e, write.path)
      })
      let before: Buffer | null = null
      if (info !== null) {
        if (!info.isFile()) throw new ApiError('not_a_file', `not a regular file: ${write.path}`, write.path)
        before = await readBytes(abs, write.path, maxBytes)
      }
      if (write.ifMatch === null) {
        if (before !== null) throw new ApiError('exists', `file already exists: ${write.path}`, write.path)
      } else if (before === null || etagOfBytes(before) !== write.ifMatch) {
        throw new ApiError('conflict', `${write.path} changed on disk; reload it`, write.path)
      }
      planned.push({ ...write, abs, before, mode: info === null ? undefined : info.mode & 0o777 })
    }
    return planned
  }

  /** Creates the missing directories above every write, one level at a time; returns them in creation order. */
  async function makeDirectories(planned: Planned[], created: string[]): Promise<void> {
    for (const { path } of planned) {
      const segments = path.split('/').slice(0, -1)
      let dir = root
      for (const segment of segments) {
        dir = join(dir, segment)
        let info = await lstat(dir).catch((e: unknown) => {
          if ((e as { code?: unknown }).code === 'ENOENT') return null
          throw fsApiError(e, path)
        })
        if (info === null) {
          try {
            await mkdir(dir)
            created.push(dir)
            continue
          } catch (e) {
            if ((e as { code?: unknown }).code !== 'EEXIST') throw fsApiError(e, path)
            info = await lstat(dir).catch((err: unknown) => {
              throw fsApiError(err, path)
            })
          }
        }
        if (info.isSymbolicLink()) throw new ApiError('outside_workspace', `${dir} is a symlink`, path)
        if (!info.isDirectory()) throw new ApiError('not_a_directory', `not a directory: ${dir}`, path)
      }
    }
  }

  async function sweepStaleTemps(dirs: Iterable<string>): Promise<void> {
    for (const dir of dirs) {
      let names: string[]
      try {
        names = await readdir(dir)
      } catch (e) {
        console.warn(`studio: can't list ${dir} to remove stale temporary files: ${String(e)}`)
        continue
      }
      for (const name of names.filter((n) => TEMP_NAME.test(n))) {
        try {
          const info = await lstat(join(dir, name))
          if (info.isFile() && Date.now() - info.mtimeMs > STALE_TEMP_MS) await unlink(join(dir, name))
        } catch (e) {
          console.warn(`studio: can't remove stale temporary file ${join(dir, name)}: ${String(e)}`)
        }
      }
    }
  }

  async function writeTemp(target: string, bytes: Uint8Array | string, mode: number | undefined): Promise<string> {
    const temp = join(dirname(target), `.${basename(target)}.studio-tmp-${randomBytes(8).toString('hex')}`)
    const handle = await open(temp, 'wx', mode ?? 0o644)
    try {
      await handle.writeFile(bytes)
      await handle.sync()
    } catch (e) {
      await handle.close()
      await unlink(temp).catch((err: unknown) => console.error(`studio: can't remove ${temp}: ${String(err)}`))
      throw e
    }
    await handle.close()
    return temp
  }

  async function placeNew(entry: Applied, p: Planned): Promise<void> {
    const temp = entry.temp
    if (temp === null) return
    try {
      await link(temp, p.abs)
    } catch (e) {
      if (!NO_HARD_LINKS.has((e as { code?: string }).code ?? '')) throw e
      const handle = await open(p.abs, 'wx', p.mode ?? 0o644)
      entry.placed = true
      try {
        await handle.writeFile(p.text)
        await handle.sync()
      } finally {
        await handle.close()
      }
      await unlink(temp)
      return
    }
    entry.placed = true
    await unlink(temp)
  }

  async function rollBack(applied: Applied[], created: string[]): Promise<void> {
    const report = (what: string, e: unknown) => console.error(`studio: rollback could not ${what}: ${String(e)}`)
    for (const { planned, temp, placed } of applied.reverse()) {
      if (temp !== null) await unlink(temp).catch((e: unknown) => report(`remove ${temp}`, e))
      if (!placed) continue
      if (planned.before === null) {
        await unlink(planned.abs).catch((e: unknown) => {
          if ((e as { code?: unknown }).code !== 'ENOENT') report(`remove ${planned.path}`, e)
        })
      } else {
        try {
          const restore = await writeTemp(planned.abs, planned.before, planned.mode)
          await rename(restore, planned.abs)
        } catch (e) {
          report(`restore ${planned.path}`, e)
        }
      }
    }
    for (const dir of [...created].reverse()) await rmdir(dir).catch((e: unknown) => report(`remove ${dir}`, e))
  }

  async function applyNow(change: Change): Promise<ChangeResult> {
    const planned = await plan(change)
    const created: string[] = []
    const applied: Applied[] = []
    try {
      await makeDirectories(planned, created)
      await sweepStaleTemps(new Set(planned.map((p) => dirname(p.abs))))
      for (const p of planned) {
        const entry: Applied = { planned: p, temp: null, placed: false }
        applied.push(entry)
        try {
          entry.temp = await writeTemp(p.abs, p.text, p.mode)
          if (p.before === null) {
            // A new file is never allowed to replace one that appeared since the check.
            await placeNew(entry, p)
          } else {
            await rename(entry.temp, p.abs)
            entry.placed = true
          }
          entry.temp = null
        } catch (e) {
          if ((e as { code?: unknown }).code === 'EEXIST') {
            throw new ApiError('exists', `file already exists: ${p.path}`, p.path)
          }
          throw fsApiError(e, p.path)
        }
      }
    } catch (e) {
      await rollBack(applied, created)
      throw e
    }
    return {
      files: planned.map((p) => ({ path: p.path, etag: etagOfBytes(Buffer.from(p.text, 'utf8')) })),
      revision: null,
    }
  }

  return {
    async listBundles() {
      let entries
      try {
        entries = await readdir(root, { withFileTypes: true })
      } catch (e) {
        throw fsApiError(e, root)
      }
      const names: string[] = []
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue
        const manifest = await lstat(join(root, entry.name, 'manifest.json')).catch((e: unknown) => {
          if ((e as { code?: unknown }).code === 'ENOENT' || (e as { code?: unknown }).code === 'EACCES') return null
          throw fsApiError(e, entry.name)
        })
        if (manifest?.isFile()) names.push(entry.name)
      }
      return names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    },

    async listDescriptorFiles() {
      const dir = join(root, DESCRIPTOR_DIR)
      const info = await lstat(dir).catch((e: unknown) => {
        if ((e as { code?: unknown }).code === 'ENOENT') return null
        throw fsApiError(e, DESCRIPTOR_DIR)
      })
      if (info === null) return []
      if (!info.isDirectory())
        throw new ApiError('not_a_directory', `${DESCRIPTOR_DIR} is not a directory`, DESCRIPTOR_DIR)
      let entries
      try {
        entries = await readdir(dir, { withFileTypes: true })
      } catch (e) {
        throw fsApiError(e, DESCRIPTOR_DIR)
      }
      return entries
        .map((entry) => `${DESCRIPTOR_DIR}/${entry.name}`)
        .filter(isDescriptorPath)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    },

    async read(paths) {
      if (paths.length > MAX_READ_PATHS) throw new ApiError('bad_request', `at most ${MAX_READ_PATHS} paths per read`)
      const results: ReadResult[] = []
      for (let i = 0; i < paths.length; i += 64) {
        results.push(...(await Promise.all(paths.slice(i, i + 64).map(readOne))))
      }
      return results
    },

    applyChange(change) {
      // Changes run one at a time, so two saves can't both pass the etag check against the same file.
      const run = queue.then(() => applyNow(change))
      queue = run.then(
        () => undefined,
        () => undefined,
      )
      return run
    },
  }
}
