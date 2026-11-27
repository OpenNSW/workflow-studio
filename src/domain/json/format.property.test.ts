// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { DEFAULT_FORMAT_OPTIONS, formatJson } from '@/domain/json/format'
import { jsonEqual, parseJson, setMember, type JsonValue } from '@/domain/json/parse'

const SEED = 20240611
const CASES = 300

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

const KEYS = ['id', 'name', 'type', 'x', '__proto__', '7', '10', 'a b', 'é', 'k"q', 'value']
const STRINGS = ['', 'a', 'Hello', 'tab\there', 'quote"', 'line\nbreak', 'é', ' ', 'x'.repeat(60)]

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

function value(rng: Rng, depth: number): JsonValue {
  const r = rng()
  if (depth <= 0 || r < 0.4) return scalar(rng)
  if (r < 0.7) return Array.from({ length: int(rng, 6) }, () => value(rng, depth - 1))
  const out: Obj = {}
  for (let i = int(rng, 5); i > 0; i--) setMember(out, pick(rng, KEYS), value(rng, depth - 1))
  return out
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

/** Every array and object in the value, with a way to replace each. */
function containers(v: JsonValue, out: JsonValue[] = []): JsonValue[] {
  if (Array.isArray(v)) {
    out.push(v)
    v.forEach((c) => containers(c, out))
  } else if (v !== null && typeof v === 'object') {
    out.push(v)
    for (const k of Object.keys(v)) containers(v[k], out)
  }
  return out
}

/** One random change somewhere in the value: insert, delete, move, reverse, replace, add or drop a member. */
function edit(rng: Rng, root: JsonValue): JsonValue {
  const target = pick(rng, containers(root).length > 0 ? containers(root) : [root])
  if (Array.isArray(target)) {
    switch (int(rng, 5)) {
      case 0:
        target.splice(int(rng, target.length + 1), 0, value(rng, 2))
        break
      case 1:
        target.splice(int(rng, target.length + 1), 1)
        break
      case 2:
        if (target.length > 1) target.splice(int(rng, target.length), 0, ...target.splice(int(rng, target.length), 1))
        break
      case 3:
        target.reverse()
        break
      default:
        if (target.length > 0) target[int(rng, target.length)] = value(rng, 2)
    }
  } else if (target !== null && typeof target === 'object') {
    const keys = Object.keys(target)
    if (rng() < 0.5 && keys.length > 0) delete target[pick(rng, keys)]
    else setMember(target, pick(rng, KEYS), value(rng, 2))
  } else {
    return value(rng, 2)
  }
  return root
}

async function sourceText(rng: Rng, v: JsonValue): Promise<string> {
  switch (int(rng, 4)) {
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

describe(`formatJson over ${CASES} seeded random edits (seed ${SEED})`, () => {
  it('always parses back to the edited value, and formatting the output again changes nothing', async () => {
    const rng = random(SEED)
    for (let i = 0; i < CASES; i++) {
      const original = parsed(JSON.stringify(value(rng, 3)))
      const source = await sourceText(rng, original)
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
