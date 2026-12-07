/** Escapes one reference token of an RFC 6901 JSON pointer. */
export function escapePointer(s: string): string {
  return s.replace(/~/g, '~0').replace(/\//g, '~1')
}

/** The member name a pointer segment stands for: `~1` is `/` and `~0` is `~`. */
export function unescapePointer(segment: string): string {
  return segment.replace(/~1/g, '/').replace(/~0/g, '~')
}
