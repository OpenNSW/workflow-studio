// @vitest-environment node
// Acceptance test AT-N1 for #12: #1's seeded property test, extended with edits that insert, append and move-and-edit
// array items holding nested objects and arrays, over sources in compact, 2-space, 4-space and Prettier layout. It has
// its own seed, so format.property.test.ts keeps its sequence.
import { describe, expect, it } from 'vitest'
import { DEFAULT_FORMAT_OPTIONS, formatJson } from '@/domain/json/format'
import { jsonEqual, parseJson, setMember, type JsonValue } from '@/domain/json/parse'

const SEED = 20261127
const CASES = 400

/** mulberry32: a small seeded generator, so a failing case can be replayed. */
function random(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Rng = () => number
type Obj = { [k: string]: JsonValue }

const KEYS = ['id', 'type', 'options', 'elements', 'input_mapping', 'detail', '__proto__', '7', 'a b', 'é', 'k"q', 'x']
const STRINGS = ['', 'a', 'Control', 'tab\there', 'quote"', 'line\nbreak', 'é', '—', 'x'.repeat(70)]

const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length)]
const int = (rng: Rng, n: number): number => Math.floor(rng() * n)

function scalar(rng: Rng): JsonValue {
  switch (int(rng, 5)) {
    case 0:
      return null
    case 1:
      return rng() < 0.5
    case 2:
      return pick(rng, [0, 1, -1, 1.5, 100, 1e21, 0.1])
    default:
      return pick(rng, STRINGS)
  }
}

/** An object whose members are often objects or arrays of objects, like form elements and workflow nodes. */
function record(rng: Rng, depth: number): Obj {
  const out: Obj = {}
  for (let i = 1 + int(rng, 4); i > 0; i--) setMember(out, pick(rng, KEYS), member(rng, depth - 1))
  return out
}

function member(rng: Rng, depth: number): JsonValue {
  const r = rng()
  if (depth <= 0 || r < 0.35) return scalar(rng)
  if (r < 0.65) return record(rng, depth)
  if (r < 0.9) return Array.from({ length: int(rng, 5) }, () => record(rng, depth - 1))
  return Array.from({ length: int(rng, 4) }, () => member(rng, depth - 1))
}

function clone(v: JsonValue): JsonValue {
  if (Array.isArray(v)) return v.map(clone)
  if (v !== null && typeof v === 'object') {
    const out: Obj = {}
    for (const k of Object.keys(v)) setMember(out, k, clone(v[k]))
    return out
  }
  return v
}

/** Every array in the value. */
function arrays(v: JsonValue, out: JsonValue[][] = []): JsonValue[][] {
  if (Array.isArray(v)) {
    out.push(v)
    v.forEach((c) => arrays(c, out))
  } else if (v !== null && typeof v === 'object') {
    for (const k of Object.keys(v)) arrays(v[k], out)
  }
  return out
}

/** Replaces one scalar somewhere inside `v` (or adds a member when it holds none); returns false when it can't. */
function editInside(rng: Rng, v: JsonValue): boolean {
  if (v === null || typeof v !== 'object') return false
  const slots: [Obj | JsonValue[], string | number][] = []
  const walk = (x: JsonValue) => {
    if (Array.isArray(x)) x.forEach((c, i) => (c !== null && typeof c === 'object' ? walk(c) : slots.push([x, i])))
    else if (x !== null && typeof x === 'object')
      for (const k of Object.keys(x)) {
        const c = x[k]
        if (c !== null && typeof c === 'object') walk(c)
        else slots.push([x, k])
      }
  }
  walk(v)
  if (slots.length === 0) {
    if (Array.isArray(v)) v.push('edited')
    else setMember(v, 'edited', true)
    return true
  }
  const [parent, key] = pick(rng, slots)
  ;(parent as Obj)[key as string] = typeof (parent as Obj)[key as string] === 'string' ? 'edited value' : 'edited'
  return true
}

/** One change of the kinds #12 is about: insert a nested item, append a copy of the last item, or move one and edit it. */
function edit(rng: Rng, root: JsonValue): JsonValue {
  const targets = arrays(root)
  if (targets.length === 0) return root
  const target = pick(rng, targets)
  switch (int(rng, 3)) {
    case 0:
      target.splice(int(rng, target.length + 1), 0, record(rng, 3))
      break
    case 1:
      if (target.length > 0) {
        const copy = clone(target[target.length - 1])
        if (rng() < 0.5) editInside(rng, copy)
        target.push(copy)
      } else target.push(record(rng, 3))
      break
    default:
      if (target.length > 1) {
        const [moved] = target.splice(int(rng, target.length), 1)
        editInside(rng, moved)
        target.splice(int(rng, target.length + 1), 0, moved)
      } else target.push(record(rng, 3))
  }
  return root
}

async function sourceText(layout: number, v: JsonValue): Promise<string> {
  switch (layout) {
    case 0:
      return JSON.stringify(v)
    case 1:
      return JSON.stringify(v, null, 2)
    case 2:
      return JSON.stringify(v, null, 4)
    default:
      return formatJson(v, null, DEFAULT_FORMAT_OPTIONS)
  }
}

function parsed(text: string): JsonValue {
  const r = parseJson(text)
  if (!r.ok) throw new Error(`${r.error.message}\n${text}`)
  return r.value
}

describe(`AT-N1: values never change (${CASES} seeded item edits, seed ${SEED})`, () => {
  it('AT-N1: every output parses back to the edited value, and formatting it again changes nothing', async () => {
    const rng = random(SEED)
    for (let i = 0; i < CASES; i++) {
      const original = parsed(JSON.stringify({ items: Array.from({ length: 1 + int(rng, 4) }, () => record(rng, 3)) }))
      const source = await sourceText(i % 4, original)
      const edited = edit(rng, clone(parsed(source)))
      const expected = parsed(JSON.stringify(edited))

      const out = await formatJson(expected, source, DEFAULT_FORMAT_OPTIONS)
      const back = parsed(out)
      // Integer-like keys may change place, never value, so the comparison ignores member order.
      expect(jsonEqual(back, expected), `case ${i}\nsource:\n${source}\noutput:\n${out}`).toBe(true)

      const again = await formatJson(back, out, DEFAULT_FORMAT_OPTIONS)
      expect(again, `case ${i} is not stable`).toBe(out)
    }
  })
})
