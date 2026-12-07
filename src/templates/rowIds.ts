/** Ids for list rows; one is never used twice. */
let rowIdCounter = 0
export const nextRowId = (): number => rowIdCounter++

/** `ids` cut to `count`, or with fresh ids appended up to it, so the rows that stay keep their ids. */
export function withCount(ids: readonly number[], count: number): number[] {
  return ids.length >= count ? ids.slice(0, count) : [...ids, ...Array.from({ length: count - ids.length }, nextRowId)]
}
