import type { StoreErrorCode } from '../shared/wire.ts'

export interface PeerInfo {
  remoteAddress: string | undefined
}

export interface GuardFailure {
  status: number
  code: Extract<StoreErrorCode, 'forbidden'>
  message: string
}

const LOOPBACK_PEER = /^(127(\.\d{1,3}){3}|::1|::ffff:127(\.\d{1,3}){3})$/
const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/

function forbidden(message: string): GuardFailure {
  return { status: 403, code: 'forbidden', message }
}

/**
 * Decides whether a request may reach the API at all: a loopback peer, `POST` with a JSON body, a loopback `Host`, an
 * `Origin` equal to `http://<Host>`, and a same-origin fetch. Nothing is read from disk before this passes. Returns null
 * when the request may continue.
 */
export function checkRequest(req: Request, peer: PeerInfo): GuardFailure | null {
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
  return null
}
