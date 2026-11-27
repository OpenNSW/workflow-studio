/** Escapes one reference token of an RFC 6901 JSON pointer. */
export function escapePointer(s: string): string {
  return s.replace(/~/g, '~0').replace(/\//g, '~1')
}
