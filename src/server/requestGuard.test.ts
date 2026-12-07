// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { checkRequest } from './requestGuard.ts'

const peer = { remoteAddress: '127.0.0.1' }

function request(headers: Record<string, string> = {}, method = 'POST'): Request {
  return new Request('http://localhost:5173/api/fs/read', {
    method,
    headers: {
      'content-type': 'application/json',
      host: 'localhost:5173',
      origin: 'http://localhost:5173',
      ...headers,
    },
    ...(method === 'POST' ? { body: '{}' } : {}),
  })
}

describe('checkRequest', () => {
  it('lets a same-origin loopback POST through with no other credential', () => {
    expect(checkRequest(request(), peer)).toBeNull()
  })

  it.each(['127.0.0.1', '127.9.9.9', '::1', '::ffff:127.0.0.1'])('accepts the loopback peer %s', (remoteAddress) => {
    expect(checkRequest(request(), { remoteAddress })).toBeNull()
  })

  it.each(['192.168.1.5', '10.0.0.1', '::ffff:10.0.0.1', undefined])('refuses the peer %s', (remoteAddress) => {
    expect(checkRequest(request(), { remoteAddress })).toMatchObject({ status: 403, code: 'forbidden' })
  })

  it('answers 405 for a method other than POST', () => {
    expect(checkRequest(request({}, 'GET'), peer)).toMatchObject({ status: 405 })
  })

  it('refuses a body that is not JSON', () => {
    const res = checkRequest(request({ 'content-type': 'text/plain' }), peer)
    expect(res).toMatchObject({ status: 403, code: 'forbidden' })
  })

  it('accepts a JSON content type with a charset', () => {
    expect(checkRequest(request({ 'content-type': 'application/json; charset=utf-8' }), peer)).toBeNull()
  })

  it.each(['evil.example.com', 'localhost.evil.com', '192.168.1.5:5173', 'localhost:abc'])(
    'refuses Host %s',
    (host) => {
      expect(checkRequest(request({ host, origin: `http://${host}` }), peer)).toMatchObject({
        code: 'forbidden',
      })
    },
  )

  it.each(['localhost', '127.0.0.1:4173', '[::1]:5173'])('accepts Host %s', (host) => {
    expect(checkRequest(request({ host, origin: `http://${host}` }), peer)).toBeNull()
  })

  it('refuses a missing or foreign Origin', () => {
    const noOrigin = new Request('http://localhost/api/x', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'localhost:5173' },
      body: '{}',
    })
    expect(checkRequest(noOrigin, peer)).toMatchObject({ code: 'forbidden' })
    expect(checkRequest(request({ origin: 'http://evil.example.com' }), peer)).toMatchObject({
      code: 'forbidden',
    })
    expect(checkRequest(request({ origin: 'https://localhost:5173' }), peer)).toMatchObject({
      code: 'forbidden',
    })
  })

  it('refuses a Sec-Fetch-Site other than same-origin, and accepts same-origin', () => {
    expect(checkRequest(request({ 'sec-fetch-site': 'cross-site' }), peer)).toMatchObject({ code: 'forbidden' })
    expect(checkRequest(request({ 'sec-fetch-site': 'same-site' }), peer)).toMatchObject({ code: 'forbidden' })
    expect(checkRequest(request({ 'sec-fetch-site': 'same-origin' }), peer)).toBeNull()
  })

  it('checks the peer before the headers', () => {
    const res = checkRequest(request({ origin: 'http://evil.example.com' }), { remoteAddress: '8.8.8.8' })
    expect(res?.message).toBe('the studio API answers only requests from this machine')
  })
})
