// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { parseJson, type JsonValue, type SourceHint } from '@/domain/json/parse'
import { MAX_SIMILARITY_CELLS, alignItems, renderJson } from '@/domain/json/render'
import { formatJson, DEFAULT_FORMAT_OPTIONS } from '@/domain/json/format'
import { prettierJson } from '@/test/acceptance/fixtureFiles'

function hintsOf(text: string): SourceHint {
  const r = parseJson(text)
  if (!r.ok) throw new Error(r.error.message)
  return r.hints
}

const align = (a: JsonValue[], b: JsonValue[]) => alignItems(a, b)

describe('alignItems', () => {
  it('pairs a common prefix and suffix', () => {
    expect(align([1, 2, 3, 4], [1, 9, 4])).toEqual([0, 1, 3])
  })

  it('pairs a longest common subsequence in the middle', () => {
    expect(align([0, 1, 2, 3, 4, 9], [0, 2, 3, 7, 8, 9])).toEqual([0, 2, 3, 4, -1, 5])
  })

  it('keeps a moved item by equality and cannot pair an edit that would cross it', () => {
    const old = [{ id: 'a', x: 1 }, { id: 'b', x: 2 }, 'end']
    const next = [{ id: 'b', x: 3 }, { id: 'a', x: 1 }, 'end']
    expect(align(old, next)).toEqual([-1, 0, 2])
  })

  it('pairs by similarity inside a gap, keeping order', () => {
    const old: JsonValue[] = [{ id: 'a', v: 1 }, { id: 'b', v: 1 }, 'tail']
    const next: JsonValue[] = [{ id: 'b', v: 2 }, { z: 0 }, 'tail']
    expect(align(old, next)).toEqual([1, -1, 2])
  })

  it('pairs what is left in a gap in order', () => {
    expect(align(['a', 'b'], ['x', 'y'])).toEqual([0, 1])
    expect(align(['a', 'b'], ['x', 'y', 'z'])).toEqual([0, 1, -1])
  })

  it('treats arrays as similar by shared items', () => {
    expect(align([[1, 2, 3], 'x'], [[1, 2, 9], 'y'])).toEqual([0, 1])
  })

  it('handles an empty old or new array', () => {
    expect(align([], [1, 2])).toEqual([-1, -1])
    expect(align([1, 2], [])).toEqual([])
  })

  it('pairs a swap with the moved items', () => {
    expect(align([{ a: 1 }, { b: 2 }, { c: 3 }], [{ b: 2 }, { a: 1 }, { c: 3 }])).toEqual([1, 0, 2])
  })

  it('pairs a move of the first item to the end', () => {
    expect(align([1, 2, 3, 4], [2, 3, 4, 1])).toEqual([1, 2, 3, 0])
  })

  it('pairs a duplicated item with an unused equal old item, else it is new', () => {
    expect(align([1, 2], [1, 2, 1])).toEqual([0, 1, -1])
    expect(align([1, 2, 1], [2, 1, 1])).toEqual([1, 0, 2])
  })

  it('uses each old index at most once', () => {
    const m = align([{ a: 1 }, { a: 1 }, { a: 2 }], [{ a: 2 }, { a: 1 }, { a: 1 }, { a: 1 }])
    const used = m.filter((i) => i >= 0)
    expect(new Set(used).size).toBe(used.length)
  })

  it('pairs in order when a gap is too large to search', () => {
    const old = Array.from({ length: 1100 }, (_, i) => ({ id: `o${i}` }))
    const next = Array.from({ length: 1100 }, (_, i) => ({ id: `n${i}` }))
    const m = align(old, next)
    expect(m).toHaveLength(1100)
    expect(m.every((o, i) => o === i)).toBe(true)
  })
})

describe('renderJson', () => {
  it('writes all-new values as compact JSON', () => {
    expect(renderJson({ a: [1, { b: 'x' }], c: {} }, null)).toBe('{"a": [1,{"b": "x"}], "c": {}}')
  })

  it('keeps a broken object broken and an inline object inline', () => {
    const src = '{\n  "a": { "x": 1 },\n  "b": {\n    "y": 2\n  }\n}\n'
    expect(renderJson(JSON.parse(src) as JsonValue, hintsOf(src))).toBe('{\n"a": {"x": 1},\n"b": {\n"y": 2\n}\n}')
  })

  it('keeps source tokens and key spellings for unchanged values and writes changed scalars as JSON', () => {
    const src = '{"caf\\u00e9": 1.0, "e": 1e3, "s": "x"}'
    const value = JSON.parse(src) as { [k: string]: JsonValue }
    expect(renderJson({ ...value, s: 'y' }, hintsOf(src))).toBe('{"caf\\u00e9": 1.0, "e": 1e3, "s": "y"}')
  })

  it('writes a new key with JSON.stringify and a new object inline', () => {
    const src = '{\n  "a": 1\n}'
    expect(renderJson({ a: 1, 'k"q': { z: 1 } }, hintsOf(src))).toBe('{\n"a": 1,\n"k\\"q": {"z": 1}\n}')
  })

  it('keeps a blank line after an unchanged member and after an unchanged item', () => {
    const src = '{\n  "a": 1,\n\n  "b": [\n    1,\n\n    2\n  ]\n}'
    expect(renderJson(JSON.parse(src) as JsonValue, hintsOf(src))).toBe('{\n"a": 1,\n\n"b": [1,\n\n2]\n}')
  })

  it('drops the blank line with a removed item', () => {
    const src = '[\n  1,\n\n  2,\n  3\n]'
    expect(renderJson([2, 3], hintsOf(src))).toBe('[2,3]')
  })

  it('writes an empty object or array as {} or []', () => {
    expect(renderJson({ a: {}, b: [] }, null)).toBe('{"a": {}, "b": []}')
  })

  it('ignores a hint of another type', () => {
    expect(renderJson({ a: 1 }, hintsOf('[1]'))).toBe('{"a": 1}')
    expect(renderJson([1], hintsOf('{"a": 1}'))).toBe('[1]')
    expect(renderJson(2, hintsOf('"x"'))).toBe('2')
  })

  describe('a new object in an array takes its nearest existing neighbour layout', () => {
    const broken = '[\n  {\n    "a": 1\n  },\n  {\n    "a": 2\n  }\n]'
    const inline = '[{ "a": 1 }, { "a": 2 }]'

    it('is broken when appended after broken objects', () => {
      expect(renderJson([{ a: 1 }, { a: 2 }, { a: 3 }], hintsOf(broken))).toBe(
        '[{\n"a": 1\n},{\n"a": 2\n},{\n"a": 3\n}]',
      )
    })

    it('is broken when inserted first before broken objects (the next neighbour)', () => {
      expect(renderJson([{ a: 0 }, { a: 1 }, { a: 2 }], hintsOf(broken))).toMatch(/^\[\{\n"a": 0\n\},\{\n"a": 1/)
    })

    it('is inline after inline objects', () => {
      expect(renderJson([{ a: 1 }, { a: 2 }, { a: 3 }], hintsOf(inline))).toBe('[{"a": 1},{"a": 2},{"a": 3}]')
    })

    it('makes two new items in a row follow the same neighbour', () => {
      const out = renderJson([{ a: 1 }, { a: 2 }, { a: 3 }, { a: 4 }], hintsOf(broken))
      expect(out).toBe('[{\n"a": 1\n},{\n"a": 2\n},{\n"a": 3\n},{\n"a": 4\n}]')
    })

    it('follows the default for a new object with no existing sibling', () => {
      expect(renderJson([{ a: 1 }], hintsOf('[]'))).toBe('[{"a": 1}]')
      expect(renderJson([{ a: 1 }], null)).toBe('[{"a": 1}]')
    })

    it('follows the default for a new member of a broken object when its siblings are scalars', () => {
      expect(renderJson({ a: 1, n: { b: 1 } }, hintsOf('{\n  "a": 1\n}'))).toBe('{\n"a": 1,\n"n": {"b": 1}\n}')
    })

    it('copies a broken object sibling for a new object member, nested members by key', () => {
      const source = '{\n  "a": {\n    "x": 1,\n    "o": {\n      "y": 2\n    }\n  }\n}'
      const out = renderJson({ a: { x: 1, o: { y: 2 } }, n: { x: 3, o: { y: 4 }, p: { z: 5 } } }, hintsOf(source))
      expect(out).toMatch(/"n": \{\n"x": 3,\n"o": \{\n"y": 4\n\},\n"p": \{"z": 5\}\n\}/)
    })

    it('copies an inline object sibling for a new object member', () => {
      const out = renderJson({ a: { x: 1 }, n: { x: 3 } }, hintsOf('{\n  "a": { "x": 1 }\n}'))
      expect(out).toBe('{\n"a": {"x": 1},\n"n": {"x": 3}\n}')
    })

    it('uses the nearest sibling before the new member, else the one after it', () => {
      const source = '{\n  "a": { "x": 1 },\n  "b": {\n    "x": 1\n  }\n}'
      const before = renderJson({ a: { x: 1 }, b: { x: 1 }, n: { x: 2 } }, hintsOf(source))
      expect(before).toMatch(/"n": \{\n"x": 2\n\}/)
      const after = renderJson({ n: { x: 2 }, a: { x: 1 }, b: { x: 1 } }, hintsOf(source))
      expect(after).toMatch(/"n": \{"x": 2\}/)
    })

    it('copies the layout of a sibling array for a new array of objects', () => {
      const source = '{\n  "a": [\n    {\n      "x": 1\n    }\n  ]\n}'
      const out = renderJson({ a: [{ x: 1 }], n: [{ x: 2 }] }, hintsOf(source))
      expect(out).toMatch(/"n": \[\{\n"x": 2\n\}\]/)
    })

    it('treats a member that changed kind as new', () => {
      const source = '{\n  "a": {\n    "x": 1\n  },\n  "n": 5\n}'
      expect(renderJson({ a: { x: 1 }, n: { x: 2 } }, hintsOf(source))).toMatch(/"n": \{\n"x": 2\n\}/)
    })

    it('follows the default for objects nested in a new item', () => {
      const out = renderJson([{ a: 1 }, { a: 2 }, { a: 3, n: { b: 1 } }], hintsOf(broken))
      expect(out).toBe('[{\n"a": 1\n},{\n"a": 2\n},{\n"a": 3,\n"n": {"b": 1}\n}]')
    })

    it('leaves an empty new object as {}', () => {
      expect(renderJson([{ a: 1 }, { a: 2 }, {}], hintsOf(broken)).endsWith(',{}]')).toBe(true)
    })

    it('treats an item matched to a non-object as new', () => {
      const out = renderJson([{ a: 1 }, { a: 2 }, { z: 1 }], hintsOf('[{\n"a": 1\n}, {\n"a": 2\n}, 5]'))
      expect(out.endsWith(',{\n"z": 1\n}]')).toBe(true)
    })
  })
})

describe('a new array item copies its neighbour layout all the way down', () => {
  const item = (o: string): string => `{\n  "id": 1,\n  "options": ${o}\n}`
  const brokenOpts = '{\n    "a": {\n      "b": 1\n    }\n  }'
  const src = `[${item(brokenOpts)}]`

  it('breaks an inner object the neighbour breaks, found by key', () => {
    const out = renderJson(
      [
        { id: 1, options: { a: { b: 1 } } },
        { id: 2, options: { a: { b: 2 } } },
      ],
      hintsOf(src),
    )
    expect(out.endsWith(',{\n"id": 2,\n"options": {\n"a": {\n"b": 2\n}\n}\n}]')).toBe(true)
  })

  it('keeps an inner object inline when the neighbour has it inline', () => {
    const inline = `[{\n"options": { "a": 1 }\n}]`
    const out = renderJson([{ options: { a: 1 } }, { options: { a: 2 } }], hintsOf(inline))
    expect(out).toBe('[{\n"options": {"a": 1}\n},{\n"options": {"a": 2}\n}]')
  })

  it('ignores a template member that is missing or of another kind', () => {
    const out = renderJson([{ o: 1 }, { o: { a: 1 }, p: { b: 1 } }], hintsOf('[{\n"o": 1\n}]'))
    expect(out).toBe('[{\n"o": 1\n},{\n"o": {"a": 1},\n"p": {"b": 1}\n}]')
  })

  it('ignores a template of the wrong kind', () => {
    expect(renderJson([{ a: 1 }, [{ b: 1 }]], hintsOf('[{\n"a": 1\n}]'))).toBe('[{\n"a": 1\n},[{"b": 1}]]')
    expect(renderJson([[{ b: 1 }], { a: { c: 1 } }], hintsOf('[[{\n"b": 1\n}]]'))).toBe(
      '[[{\n"b": 1\n}],{"a": {"c": 1}}]',
    )
  })

  it('takes array items by index, then the neighbour array last item', () => {
    const hint = hintsOf('[{\n"l": [{\n"x": 1\n}, {\n"x": 2\n}]\n}]')
    const out = renderJson([{ l: [{ x: 1 }, { x: 2 }] }, { l: [{ x: 1 }, { x: 2 }, { x: 3 }] }], hint)
    expect(out).toBe('[{\n"l": [{\n"x": 1\n},{\n"x": 2\n}]\n},{\n"l": [{\n"x": 1\n},{\n"x": 2\n},{\n"x": 3\n}]\n}]')
  })

  it('gives the default for items of a new array when the neighbour array is empty', () => {
    const out = renderJson([{ l: [] }, { l: [{ x: 1 }] }], hintsOf('[{\n"l": []\n}]'))
    expect(out).toBe('[{\n"l": []\n},{\n"l": [{"x": 1}]\n}]')
  })

  it('reaches objects inside an item that is itself an array', () => {
    const out = renderJson([[{ a: 1 }], [{ a: 2 }]], hintsOf('[[{\n"a": 1\n}]]'))
    expect(out).toBe('[[{\n"a": 1\n}],[{\n"a": 2\n}]]')
  })

  it('treats an array item matched to a non-array as new', () => {
    const out = renderJson([[{ a: 1 }], [{ a: 2 }]], hintsOf('[[{\n"a": 1\n}], 5]'))
    expect(out).toBe('[[{\n"a": 1\n}],[{\n"a": 2\n}]]')
  })

  it('keeps the layout of hinted objects when nothing is new', () => {
    const text = '[{\n"a": { "b": 1 }\n}, {\n"a": { "b": 2 }\n}]'
    expect(renderJson(JSON.parse(text) as JsonValue, hintsOf(text))).toBe('[{\n"a": {"b": 1}\n},{\n"a": {"b": 2}\n}]')
  })

  it('handles a long run of new items', () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ a: i }))
    const out = renderJson([{ a: -1 }, ...many], hintsOf('[{\n"a": -1\n}]'))
    expect(out.startsWith('[{\n"a": -1\n},{\n"a": 0\n}')).toBe(true)
  })
})

describe('moves keep their layout through Prettier', () => {
  const source = `[
  {
    "id": "a",
    "opts": { "x": 1 }
  },
  {
    "id": "b",
    "opts": { "x": 2 }
  },
  { "id": "c" }
]
`

  it('swapping two adjacent broken objects equals the hand cut and paste', async () => {
    expect(await prettierJson(source)).toBe(source)
    const value = JSON.parse(source) as JsonValue[]
    const out = await formatJson([value[1], value[0], value[2]], source, DEFAULT_FORMAT_OPTIONS)
    const byHand = await prettierJson(
      `[\n  {\n    "id": "b",\n    "opts": { "x": 2 }\n  },\n  {\n    "id": "a",\n    "opts": { "x": 1 }\n  },\n  { "id": "c" }\n]`,
    )
    expect(out).toBe(byHand)
  })

  it('moving the first item to the end equals the hand cut and paste', async () => {
    const value = JSON.parse(source) as JsonValue[]
    const out = await formatJson([value[1], value[2], value[0]], source, DEFAULT_FORMAT_OPTIONS)
    const byHand = await prettierJson(
      `[\n  {\n    "id": "b",\n    "opts": { "x": 2 }\n  },\n  { "id": "c" },\n  {\n    "id": "a",\n    "opts": { "x": 1 }\n  }\n]`,
    )
    expect(out).toBe(byHand)
  })
})

describe('__proto__ members', () => {
  const source = '{\n  "__proto__": { "a": 1 },\n  "b": 2\n}\n'

  function parsed(text: string) {
    const result = parseJson(text)
    if (!result.ok) throw new Error('valid JSON expected')
    return result
  }

  it('renders an own __proto__ member from the value and leaves Object.prototype alone', () => {
    const { value, hints } = parsed(source)
    const reparsed = parseJson(renderJson(value, hints))
    expect(reparsed.ok && Object.keys(reparsed.value as object)).toEqual(['__proto__', 'b'])
    expect(Object.prototype).not.toHaveProperty('a')
  })

  it('keeps the member through an edit with formatJson', async () => {
    const { value } = parsed(source)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('object expected')
    const edited: { [k: string]: JsonValue } = {}
    for (const key of Object.keys(value)) {
      Object.defineProperty(edited, key, {
        value: key === 'b' ? 3 : value[key],
        enumerable: true,
        writable: true,
        configurable: true,
      })
    }
    const out = await formatJson(edited, source, DEFAULT_FORMAT_OPTIONS)
    expect(out).toBe('{\n  "__proto__": { "a": 1 },\n  "b": 3\n}\n')
    expect(({} as Record<string, unknown>).a).toBeUndefined()
  })
})

describe('alignItems on large arrays', () => {
  // An even side, so no item of the reversed rows sits where its old twin does.
  const side = 2 * Math.ceil(Math.sqrt(MAX_SIMILARITY_CELLS) / 2) + 2
  const rows = (n: number, v: number): JsonValue[] => Array.from({ length: n }, (_, i) => ({ id: `k${i}`, v }))
  const identity = (n: number): number[] => Array.from({ length: n }, (_, i) => i)

  it('pairs a gap larger than the similarity limit in order', () => {
    expect(side * side).toBeGreaterThan(MAX_SIMILARITY_CELLS)
    expect(align(rows(side, 0), rows(side, 1).reverse())).toEqual(identity(side))
  })

  it('pairs a gap within the limit by similarity, so the same shape does not pair in order', () => {
    const n = 4
    expect(n * n).toBeLessThanOrEqual(MAX_SIMILARITY_CELLS)
    expect(align(rows(n, 0), rows(n, 1).reverse())).not.toEqual(identity(n))
  })

  it('pairs equal items anywhere, each old item once and the first unused one first', () => {
    const old: JsonValue[] = [{ a: 1, b: 2 }, 'x', { b: 2, a: 1 }, 'x']
    expect(align(old, ['x', 'x', 'x', { a: 1, b: 2 }, { a: 1, b: 2 }, { a: 1, b: 2 }])).toEqual([1, 3, -1, 0, 2, -1])
  })

  it('reverses thousands of equal items exactly', () => {
    const n = 3000
    const old = Array.from({ length: n }, (_, i): JsonValue => ({ id: i }))
    expect(align(old, [...old].reverse())).toEqual(identity(n).reverse())
  })
})
