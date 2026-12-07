import { createHash, timingSafeEqual } from 'node:crypto'
import { SESSION_TOKEN_HEADER, type StoreErrorCode } from '../shared/wire.ts'

export interface PeerInfo {
  remoteAddress: string | undefined
}

export interface GuardFailure {
  status: number
  code: Extract<StoreErrorCode, 'forbidden' | 'bad_token'>
  message: string
}

const LOOPBACK_PEER = /^(127(\.\d{1,3}){3}|::1|::ffff:127(\.\d{1,3}){3})$/
const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/

function forbidden(message: string): GuardFailure {
  return { status: 403, code: 'forbidden', message }
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest()
}

export function tokenMatches(given: string | null, expected: string): boolean {
  return timingSafeEqual(digest(given ?? ''), digest(expected)) && given !== null && given !== ''
}

/**
 * Decides whether a request may reach the API at all: a loopback peer, `POST` with a JSON body, a loopback `Host`, an
 * `Origin` equal to `http://<Host>`, a same-origin fetch, and the session token. Nothing is read from disk before
 * this passes. Returns null when the request may continue.
 */
export function checkRequest(req: Request, peer: PeerInfo, expectedToken: string): GuardFailure | null {
  if (peer.remoteAddress === undefined || !LOOPBACK_PEER.test(peer.remoteAddress)) {
    return forbidden('the studio API answers only requests from this machine')
  }
  if (req.method !== 'POST') return { status: 405, code: 'forbidden', message: 'the studio API accepts only POST' }
  const contentType = req.headers.get('content-type') ?? ''
  if (contentType.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return forbidden('requests must have Content-Type: application/json')
  }
  const host = req.headers.get('host')
  if (host === null || !LOOPBACK_HOST.test(host)) return forbidden('the Host header must be localhost')
  if (req.headers.get('origin') !== `http://${host}`) return forbidden('the Origin header must be the studio page')
  const fetchSite = req.headers.get('sec-fetch-site')
  if (fetchSite !== null && fetchSite !== 'same-origin') return forbidden('cross-site requests are refused')
  if (!tokenMatches(req.headers.get(SESSION_TOKEN_HEADER), expectedToken)) {
    return {
      status: 403,
      code: 'bad_token',
      message: 'The session token is missing or out of date; open the link printed in the terminal',
    }
  }
  return null
}
