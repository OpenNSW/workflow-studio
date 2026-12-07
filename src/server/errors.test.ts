// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ApiError, codeForFsError, fsApiError } from './errors.ts'

describe('ApiError', () => {
  it('maps codes to statuses', () => {
    expect(new ApiError('forbidden', 'x').status).toBe(403)
    expect(new ApiError('not_found', 'x').status).toBe(404)
    expect(new ApiError('conflict', 'x').status).toBe(409)
    expect(new ApiError('disk_full', 'x').status).toBe(507)
    expect(new ApiError('api_disabled', 'x').status).toBe(503)
  })

  it('serialises to the wire body, with the path only when there is one', () => {
    expect(new ApiError('exists', 'm', 'a/b.json').toBody()).toEqual({
      error: { code: 'exists', message: 'm', path: 'a/b.json' },
    })
    expect(new ApiError('exists', 'm').toBody()).toEqual({ error: { code: 'exists', message: 'm' } })
  })
})

describe('codeForFsError', () => {
  it.each([
    ['ENOENT', 'not_found'],
    ['ENOTDIR', 'not_found'],
    ['EACCES', 'permission_denied'],
    ['EPERM', 'permission_denied'],
    ['EROFS', 'permission_denied'],
    ['ENOSPC', 'disk_full'],
    ['EIO', 'io'],
  ])('%s is %s', (errno, code) => {
    expect(codeForFsError(Object.assign(new Error('x'), { code: errno }))).toBe(code)
  })

  it('treats a value without a code as io', () => {
    expect(codeForFsError('boom')).toBe('io')
    expect(codeForFsError(null)).toBe('io')
  })
})

describe('fsApiError', () => {
  it('keeps an ApiError as it is', () => {
    const e = new ApiError('exists', 'm')
    expect(fsApiError(e, 'p')).toBe(e)
  })

  it('names the path and takes the code from the errno', () => {
    const e = fsApiError(Object.assign(new Error('nope'), { code: 'EACCES' }), 'a/b.json')
    expect(e.code).toBe('permission_denied')
    expect(e.message).toContain('a/b.json')
    expect(e.path).toBe('a/b.json')
  })
})
