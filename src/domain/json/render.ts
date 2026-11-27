import { jsonEqual, type JsonValue, type SourceHint } from '@/domain/json/parse'

/** Largest old × new gap for the longest-common-subsequence step. */
const MAX_LCS_CELLS = 1e6
/**
 * Largest old × new gap for the similarity step. Each cell compares two items member by member, which costs more than
 * an equality check, so the limit is lower than the one above. A larger gap pairs its items in order instead, which
 * keeps an edit of a very large array (a static data file) linear in its size.
 */
export const MAX_SIMILARITY_CELLS = 1e5

/** `JSON.stringify` with object members in key order, so equal values give equal text whatever their member order. */
function canonicalJson(v: JsonValue): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`
  if (isObject(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v)
}

function isObject(v: JsonValue): v is { [k: string]: JsonValue } {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

/** Equal members plus shared keys / 1000 for objects, equal items for arrays; 0 for anything else. */
function similarity(a: JsonValue, b: JsonValue): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    const inA = new Set(a.map(canonicalJson))
    return b.filter((x) => inA.has(canonicalJson(x))).length
  }
  if (isObject(a) && isObject(b)) {
    const shared = Object.keys(b).filter((k) => Object.hasOwn(a, k))
    return shared.filter((k) => jsonEqual(a[k], b[k])).length + shared.length / 1000
  }
  return 0
}

/** The order-keeping pairing of old and new indices that maximises the total similarity. */
function similarPairs(
  oldItems: readonly JsonValue[],
  oldIdx: number[],
  newItems: readonly JsonValue[],
  newIdx: number[],
): [number, number][] {
  const n = oldIdx.length
  const m = newIdx.length
  if (n === 0 || m === 0 || n * m > MAX_SIMILARITY_CELLS) return []
  const score = (a: number, b: number): number => similarity(oldItems[oldIdx[a]], newItems[newIdx[b]])
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  for (let a = n - 1; a >= 0; a--) {
    for (let b = m - 1; b >= 0; b--) {
      const w = score(a, b)
      best[a][b] = Math.max(best[a + 1][b], best[a][b + 1], w > 0 ? best[a + 1][b + 1] + w : 0)
    }
  }
  const out: [number, number][] = []
  let a = 0
  let b = 0
  while (a < n && b < m) {
    const w = score(a, b)
    if (w > 0 && best[a][b] === best[a + 1][b + 1] + w) {
      out.push([oldIdx[a], newIdx[b]])
      a++
      b++
    } else if (best[a + 1][b] >= best[a][b + 1]) a++
    else b++
  }
  return out
}

/**
 * Pairs each item of `next` with the item of `old` it is an edit of, or -1 when it is new. Each old index is used at most once.
 * Order: common prefix and suffix, then the longest common subsequence (these are the anchors), then equal items anywhere
 * (moves and duplicates), then within each gap between anchors the order-keeping best similarity, then whatever is left in order.
 */
export function alignItems(old: readonly JsonValue[], next: readonly JsonValue[]): number[] {
  const n = old.length
  const m = next.length
  const match = new Array<number>(m).fill(-1)
  const used = new Array<boolean>(n).fill(false)
  const pair = (o: number, k: number): void => {
    match[k] = o
    used[o] = true
  }

  let prefix = 0
  while (prefix < n && prefix < m && jsonEqual(old[prefix], next[prefix])) {
    pair(prefix, prefix)
    prefix++
  }
  let suffix = 0
  while (suffix < n - prefix && suffix < m - prefix && jsonEqual(old[n - 1 - suffix], next[m - 1 - suffix])) {
    pair(n - 1 - suffix, m - 1 - suffix)
    suffix++
  }

  const oldStart = prefix
  const oldEnd = n - suffix
  const newStart = prefix
  const newEnd = m - suffix
  const gapOld = oldEnd - oldStart
  const gapNew = newEnd - newStart
  const anchors: [number, number][] = [[oldStart - 1, newStart - 1]]
  if (gapOld > 0 && gapNew > 0 && gapOld * gapNew <= MAX_LCS_CELLS) {
    const lcs = Array.from({ length: gapOld + 1 }, () => new Int32Array(gapNew + 1))
    for (let a = gapOld - 1; a >= 0; a--) {
      for (let b = gapNew - 1; b >= 0; b--) {
        lcs[a][b] = jsonEqual(old[oldStart + a], next[newStart + b])
          ? lcs[a + 1][b + 1] + 1
          : Math.max(lcs[a + 1][b], lcs[a][b + 1])
      }
    }
    let a = 0
    let b = 0
    while (a < gapOld && b < gapNew) {
      if (jsonEqual(old[oldStart + a], next[newStart + b])) {
        pair(oldStart + a, newStart + b)
        anchors.push([oldStart + a, newStart + b])
        a++
        b++
      } else if (lcs[a + 1][b] >= lcs[a][b + 1]) a++
      else b++
    }
  }
  anchors.push([oldEnd, newEnd])

  // Equal items anywhere: the unused old items by canonical text, in index order, so each new item takes the first.
  const unusedOld = new Map<string, { indices: number[]; next: number }>()
  if (match.includes(-1)) {
    for (let o = 0; o < n; o++) {
      if (used[o]) continue
      const key = canonicalJson(old[o])
      const entry = unusedOld.get(key)
      if (entry) entry.indices.push(o)
      else unusedOld.set(key, { indices: [o], next: 0 })
    }
  }
  if (unusedOld.size > 0) {
    for (let k = 0; k < m; k++) {
      if (match[k] >= 0) continue
      const entry = unusedOld.get(canonicalJson(next[k]))
      if (entry && entry.next < entry.indices.length) pair(entry.indices[entry.next++], k)
    }
  }

  for (let q = 0; q + 1 < anchors.length; q++) {
    const oldIdx: number[] = []
    const newIdx: number[] = []
    for (let o = anchors[q][0] + 1; o < anchors[q + 1][0]; o++) if (!used[o]) oldIdx.push(o)
    for (let k = anchors[q][1] + 1; k < anchors[q + 1][1]; k++) if (match[k] < 0) newIdx.push(k)
    const pairs = similarPairs(old, oldIdx, next, newIdx)
    for (const [o, k] of pairs) pair(o, k)
    // What similarity left over pairs in order, between the similar pairs.
    const bounds: [number, number][] = [
      [-1, -1],
      ...pairs.map(([o, k]): [number, number] => [oldIdx.indexOf(o), newIdx.indexOf(k)]),
      [oldIdx.length, newIdx.length],
    ]
    for (let z = 0; z + 1 < bounds.length; z++) {
      let a = bounds[z][0] + 1
      let b = bounds[z][1] + 1
      while (a < bounds[z + 1][0] && b < bounds[z + 1][1]) {
        pair(oldIdx[a], newIdx[b])
        a++
        b++
      }
    }
  }
  return match
}

function isBrokenObjectHint(hint: SourceHint | undefined): boolean {
  return hint?.type === 'object' && hint.broken
}

function renderArray(value: JsonValue[], hint: SourceHint | null): string {
  const items = hint?.type === 'array' ? hint.items : []
  const match = items.length > 0 ? alignItems(hint?.type === 'array' ? hint.value : [], value) : value.map(() => -1)
  const neighbourBroken = (k: number): boolean => {
    for (let j = k - 1; j >= 0; j--) if (match[j] >= 0) return isBrokenObjectHint(items[match[j]].hint)
    for (let j = k + 1; j < value.length; j++) if (match[j] >= 0) return isBrokenObjectHint(items[match[j]].hint)
    return false
  }
  const parts = value.map((item, k) => {
    const old = match[k] >= 0 ? items[match[k]] : undefined
    const takesNeighbour = old?.hint.type !== 'object' && isObject(item)
    const text = renderValue(item, old?.hint ?? null, takesNeighbour && neighbourBroken(k))
    if (k === value.length - 1) return text
    return text + (old?.blankAfter ? ',\n\n' : ',')
  })
  return `[${parts.join('')}]`
}

function renderObject(value: { [k: string]: JsonValue }, hint: SourceHint | null, layoutBroken: boolean): string {
  const keys = Object.keys(value)
  if (keys.length === 0) return '{}'
  const objectHint = hint?.type === 'object' ? hint : null
  const broken = objectHint ? objectHint.broken : layoutBroken
  const parts = keys.map((key, i) => {
    const member = objectHint?.members.get(key)
    const text = `${member ? member.keyRaw : JSON.stringify(key)}: ${renderValue(value[key], member?.hint ?? null, false)}`
    if (i === keys.length - 1) return text
    return text + (member?.blankAfter ? ',\n\n' : broken ? ',\n' : ', ')
  })
  return `${broken ? '{\n' : '{'}${parts.join('')}${broken ? '\n}' : '}'}`
}

function renderValue(value: JsonValue, hint: SourceHint | null, layoutBroken: boolean): string {
  if (Array.isArray(value)) return renderArray(value, hint)
  if (isObject(value)) return renderObject(value, hint, layoutBroken)
  if (hint?.type === 'scalar' && hint.value === value) return hint.raw
  return JSON.stringify(value)
}

/**
 * Text that Prettier reads as the source with the same change made by hand. Unchanged scalars and keys keep their source
 * spelling, objects keep their broken or inline layout, and a blank line after an unchanged member or item is kept. Anything
 * new is compact JSON, except that a new object in an array takes the layout of its nearest existing neighbour.
 * A null hint renders a value that has no source.
 */
export function renderJson(value: JsonValue, hint: SourceHint | null): string {
  return renderValue(value, hint, false)
}
