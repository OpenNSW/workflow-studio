import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { ApiError, fsApiError } from './errors.ts'

export const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024

/**
 * Reads a regular file through a handle opened without following symlinks. `O_NONBLOCK` makes opening a FIFO return,
 * so the `fstat` check can refuse it.
 */
export async function readBytes(abs: string, path: string, maxBytes: number): Promise<Buffer> {
  let handle
  try {
    handle = await open(abs, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  } catch (e) {
    const code = (e as { code?: unknown }).code
    if (code === 'ENOENT' || code === 'ENOTDIR') throw new ApiError('not_found', `file not found: ${path}`, path)
    if (code === 'ELOOP') throw new ApiError('not_a_file', `not a regular file: ${path}`, path)
    throw fsApiError(e, path)
  }
  try {
    const info = await handle.stat()
    if (!info.isFile()) throw new ApiError('not_a_file', `not a regular file: ${path}`, path)
    if (info.size > maxBytes) throw new ApiError('too_large', `${path} is larger than ${maxBytes} bytes`, path)
    const bytes = await handle.readFile()
    if (bytes.length > maxBytes) throw new ApiError('too_large', `${path} is larger than ${maxBytes} bytes`, path)
    return bytes
  } catch (e) {
    throw fsApiError(e, path)
  } finally {
    await handle.close()
  }
}
