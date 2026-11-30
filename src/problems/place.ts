import type { Problem } from '@/domain/validation/problem'

/** Where a problem is, for a name or a caption: its node, its edge, its pointer, or the whole file. */
export function placeOf(p: Problem): string {
  if (p.nodeId !== undefined) return `node ${p.nodeId}`
  if (p.edgeId !== undefined) return `edge ${p.edgeId}`
  return p.pointer === '' ? 'whole file' : p.pointer
}
