import { randomBytes } from 'node:crypto'

const KEY = Symbol.for('workflow-studio.session-token')

/**
 * The session token of this Node process: 32 random bytes, base64url. It is kept on `globalThis` so a Vite config
 * reload, which loads this module again, keeps the token the user already has.
 */
export function sessionToken(): string {
  const holder = globalThis as { [KEY]?: string }
  holder[KEY] ??= randomBytes(32).toString('base64url')
  return holder[KEY]
}
