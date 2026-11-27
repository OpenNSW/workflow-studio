// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { checkRequest, tokenMatches } from './requestGuard.ts'

const TOKEN = 'secret-token-value'
const peer = { remoteAddress: '127.0.0.1' }

function request(headers: Record<string, string> = {}, method = 'POST'): Request {
  return new Request('http://localhost:5173/api/fs/read', {
    method,
    headers: {
      'content-type': 'application/json',
      host: 'localhost:5173',
      origin: 'http://localhost:5173',
      'x-studio-token': TOKEN,
      ...headers,
    },
    ...(method === 'POST' ? { body: '{}' } : {}),
  })
}

describe('checkRequest', () => {
  it('lets a same-origin loopback POST with the token through', () => {
    expect(checkRequest(request(), peer, TOKEN)).toBeNull()
  })

  it.each(['127.0.0.1', '127.9.9.9', '::1', '::ffff:127.0.0.1'])('accepts the loopback peer %s', (remoteAddress) => {
    expect(checkRequest(request(), { remoteAddress }, TOKEN)).toBeNull()
  })

  it.each(['192.168.1.5', '10.0.0.1', '::ffff:10.0.0.1', undefined])('refuses the peer %s', (remoteAddress) => {
    expect(checkRequest(request(), { remoteAddress }, TOKEN)).toMatchObject({ status: 403, code: 'forbidden' })
  })

  it('answers 405 for a method other than POST', () => {
    expect(checkRequest(request({}, 'GET'), peer, TOKEN)).toMatchObject({ status: 405 })
  })

  it('refuses a body that is not JSON', () => {
    const res = checkRequest(request({ 'content-type': 'text/plain' }), peer, TOKEN)
    expect(res).toMatchObject({ status: 403, code: 'forbidden' })
  })

  it('accepts a JSON content type with a charset', () => {
    expect(checkRequest(request({ 'content-type': 'application/json; charset=utf-8' }), peer, TOKEN)).toBeNull()
  })

  it.each(['evil.example.com', 'localhost.evil.com', '192.168.1.5:5173', 'localhost:abc'])(
    'refuses Host %s',
    (host) => {
      expect(checkRequest(request({ host, origin: `http://${host}` }), peer, TOKEN)).toMatchObject({
        code: 'forbidden',
      })
    },
  )

  it.each(['localhost', '127.0.0.1:4173', '[::1]:5173'])('accepts Host %s', (host) => {
    expect(checkRequest(request({ host, origin: `http://${host}` }), peer, TOKEN)).toBeNull()
  })

  it('refuses a missing or foreign Origin', () => {
    const noOrigin = new Request('http://localhost/api/x', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'localhost:5173', 'x-studio-token': TOKEN },
      body: '{}',
    })
    expect(checkRequest(noOrigin, peer, TOKEN)).toMatchObject({ code: 'forbidden' })
    expect(checkRequest(request({ origin: 'http://evil.example.com' }), peer, TOKEN)).toMatchObject({
      code: 'forbidden',
    })
    expect(checkRequest(request({ origin: 'https://localhost:5173' }), peer, TOKEN)).toMatchObject({
      code: 'forbidden',
    })
  })

  it('refuses a Sec-Fetch-Site other than same-origin, and accepts same-origin', () => {
    expect(checkRequest(request({ 'sec-fetch-site': 'cross-site' }), peer, TOKEN)).toMatchObject({ code: 'forbidden' })
    expect(checkRequest(request({ 'sec-fetch-site': 'same-site' }), peer, TOKEN)).toMatchObject({ code: 'forbidden' })
    expect(checkRequest(request({ 'sec-fetch-site': 'same-origin' }), peer, TOKEN)).toBeNull()
  })

  it('answers bad_token for a missing, wrong or empty token', () => {
    const noToken = new Request('http://localhost/api/x', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'localhost:5173', origin: 'http://localhost:5173' },
      body: '{}',
    })
    for (const res of [
      checkRequest(noToken, peer, TOKEN),
      checkRequest(request({ 'x-studio-token': 'wrong' }), peer, TOKEN),
      checkRequest(request({ 'x-studio-token': TOKEN.slice(0, -1) + 'x' }), peer, TOKEN),
      checkRequest(request({ 'x-studio-token': '' }), peer, TOKEN),
    ]) {
      expect(res).toMatchObject({ status: 403, code: 'bad_token' })
    }
  })

  it('checks the peer before the token', () => {
    const res = checkRequest(request({ 'x-studio-token': 'wrong' }), { remoteAddress: '8.8.8.8' }, TOKEN)
    expect(res?.code).toBe('forbidden')
  })
})

describe('tokenMatches', () => {
  it('matches only the exact token', () => {
    expect(tokenMatches(TOKEN, TOKEN)).toBe(true)
    expect(tokenMatches(null, TOKEN)).toBe(false)
    expect(tokenMatches('', TOKEN)).toBe(false)
    expect(tokenMatches('', '')).toBe(false)
  })
})
