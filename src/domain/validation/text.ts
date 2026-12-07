/** `value` when it is a string, else the empty string: how Go reads a member that is missing or null. */
export const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** The last segment of a JSON pointer, unescaped, for a message; `the file` for the root. */
export function lastSegment(pointer: string): string {
  return (pointer.slice(pointer.lastIndexOf('/') + 1) || 'the file').replace(/~1/g, '/').replace(/~0/g, '~')
}

/** `1 error`, `2 errors`. */
export const plural = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`
