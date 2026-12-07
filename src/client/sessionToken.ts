const STORAGE_KEY = 'workflow-studio.token'

type TokenStorage = Pick<Storage, 'getItem' | 'setItem'>

let remembered: string | null = null

/** Forgets the token held in memory. */
export function forgetSessionToken(): void {
  remembered = null
}

/** Keeps the token in memory and, where storage is available, in session storage. */
export function rememberSessionToken(token: string, storage: TokenStorage | null): void {
  remembered = token
  try {
    storage?.setItem(STORAGE_KEY, token)
  } catch {
    // Storage can be blocked or full; the token then lives in memory for this page only.
  }
}

function storedToken(storage: TokenStorage | null): string | null {
  try {
    return storage?.getItem(STORAGE_KEY) ?? null
  } catch {
    // Blocked storage means no stored token.
    return null
  }
}

/**
 * Takes the session token from the URL fragment (`#token=…`), which no request, log or `Referer` carries, and removes
 * the fragment from the address bar. Without a fragment it uses the token held in memory, then session storage.
 */
export function takeSessionToken(
  loc: { hash: string; pathname: string; search: string },
  storage: TokenStorage | null,
  replaceUrl: (url: string) => void,
): string | null {
  const fromFragment = new URLSearchParams(loc.hash.replace(/^#/, '')).get('token')
  if (fromFragment !== null && fromFragment !== '') {
    rememberSessionToken(fromFragment, storage)
    replaceUrl(`${loc.pathname}${loc.search}`)
    return fromFragment
  }
  return remembered ?? storedToken(storage)
}

/** `window.sessionStorage`, or null where reading it throws (blocked storage). */
export function browserSessionStorage(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    // Blocked storage is the same as no storage.
    return null
  }
}
