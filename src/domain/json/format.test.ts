// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_FORMAT_OPTIONS, formatJson, parseFormatConfig } from '@/domain/json/format'
import { parseJson, type JsonValue } from '@/domain/json/parse'
import { prettierJson, studioPrettierOptions } from '@/test/acceptance/fixtureFiles'

const CORPUS = resolve(import.meta.dirname, '../../../test/fixtures/json-corpus')
const INTEGER_KEY_FIXTURE = 'tnsw--sltb--1-application--traderinput_jsonform.json'
const corpusFiles = readdirSync(CORPUS).filter((f) => f.endsWith('.json'))

function valueOf(text: string): JsonValue {
  const r = parseJson(text)
  if (!r.ok) throw new Error(r.error.message)
  return r.value
}

describe('DEFAULT_FORMAT_OPTIONS', () => {
  it("matches this repository's .prettierrc where it affects JSON", () => {
    const rc = studioPrettierOptions()
    const { printWidth, tabWidth, useTabs, endOfLine } = rc
    expect(DEFAULT_FORMAT_OPTIONS).toEqual({ printWidth, tabWidth, useTabs, endOfLine })
  })
})

describe('parseFormatConfig', () => {
  it('uses the defaults when there is no .prettierrc', () => {
    expect(parseFormatConfig(null)).toEqual({ options: DEFAULT_FORMAT_OPTIONS, from: 'default', error: null })
  })

  it('applies the supported options over the defaults', () => {
    const f = parseFormatConfig(
      '{"printWidth": 80, "tabWidth": 4, "useTabs": true, "endOfLine": "crlf", "objectWrap": "collapse", "bracketSpacing": false, "quoteProps": "preserve"}',
    )
    expect(f.error).toBeNull()
    expect(f.from).toBe('.prettierrc')
    expect(f.options).toEqual({
      printWidth: 80,
      tabWidth: 4,
      useTabs: true,
      endOfLine: 'crlf',
      objectWrap: 'collapse',
      bracketSpacing: false,
      quoteProps: 'preserve',
    })
  })

  it('ignores options the json printer does not read', () => {
    const f = parseFormatConfig('{"semi": false, "singleQuote": true, "trailingComma": "all", "arrowParens": "always"}')
    expect(f).toEqual({ options: DEFAULT_FORMAT_OPTIONS, from: '.prettierrc', error: null })
  })

  it('keeps endOfLine auto for the save to resolve', () => {
    expect(parseFormatConfig('{"endOfLine": "auto"}').options.endOfLine).toBe('auto')
  })

  it('reports YAML or other non-JSON text with its position', () => {
    const f = parseFormatConfig('printWidth: 100\n')
    expect(f.error).toMatchObject({ code: 'format_config_invalid', line: 1 })
    expect(f.error?.message).toContain('.prettierrc')
    expect(f.options).toEqual(DEFAULT_FORMAT_OPTIONS)
  })

  it('reports an option of the wrong type or value', () => {
    for (const rc of [
      '{"printWidth": "80"}',
      '{"printWidth": 0}',
      '{"printWidth": 1.5}',
      '{"tabWidth": -1}',
      '{"useTabs": "yes"}',
      '{"bracketSpacing": 1}',
      '{"endOfLine": "windows"}',
      '{"objectWrap": "always"}',
      '{"quoteProps": "never"}',
    ]) {
      expect(parseFormatConfig(rc).error?.code, rc).toBe('format_config_invalid')
    }
  })

  it('reports a config that is not an object', () => {
    expect(parseFormatConfig('[1]').error?.code).toBe('format_config_invalid')
  })

  it('reports keys that would make the output depend on rules the studio does not apply', () => {
    for (const key of ['overrides', 'plugins', 'parser', 'requirePragma', 'insertPragma', 'checkIgnorePragma']) {
      const f = parseFormatConfig(`{"${key}": []}`)
      expect(f.error?.message, key).toContain(key)
    }
  })

  it('accepts tabWidth 0 and an empty config', () => {
    expect(parseFormatConfig('{"tabWidth": 0}').options.tabWidth).toBe(0)
    expect(parseFormatConfig('{}').error).toBeNull()
  })
})

describe('formatJson', () => {
  it('writes a new document the way Prettier writes new input', async () => {
    const text = await formatJson(
      { id: 'x', nodes: [{ id: 'a' }, { id: 'b' }], edges: [] },
      null,
      DEFAULT_FORMAT_OPTIONS,
    )
    expect(text).toBe('{ "id": "x", "nodes": [{ "id": "a" }, { "id": "b" }], "edges": [] }\n')
  })

  it('breaks lines wider than printWidth', async () => {
    const text = await formatJson({ a: 'x'.repeat(30), b: 'y'.repeat(30) }, null, {
      ...DEFAULT_FORMAT_OPTIONS,
      printWidth: 40,
    })
    expect(text).toBe(`{\n  "a": "${'x'.repeat(30)}",\n  "b": "${'y'.repeat(30)}"\n}\n`)
  })

  it('honours tabs and a CRLF setting', async () => {
    const text = await formatJson({ a: { b: 1 } }, '{\n"a": {\n"b": 1}}', {
      ...DEFAULT_FORMAT_OPTIONS,
      useTabs: true,
      endOfLine: 'crlf',
    })
    expect(text).toBe('{\r\n\t"a": {\r\n\t\t"b": 1\r\n\t}\r\n}\r\n')
  })

  it('resolves endOfLine auto to the first line ending of the source, or lf', async () => {
    const auto = { ...DEFAULT_FORMAT_OPTIONS, endOfLine: 'auto' as const }
    expect(await formatJson({ a: { b: 1 } }, '{\r\n"a": {\r\n"b": 1}}', auto)).toBe(
      '{\r\n  "a": {\r\n    "b": 1\r\n  }\r\n}\r\n',
    )
    expect(await formatJson({ a: { b: 1 } }, '{\n"a": {\n"b": 1}}', auto)).toBe('{\n  "a": {\n    "b": 1\n  }\n}\n')
    expect(await formatJson({ a: { b: 1 } }, null, auto)).toBe('{ "a": { "b": 1 } }\n')
    expect(await formatJson({ a: 1 }, '{"a": 1}', auto)).toBe('{ "a": 1 }\n')
  })

  it('treats a source that does not parse as no source', async () => {
    expect(await formatJson({ a: { b: 1 } }, '{"a": ', DEFAULT_FORMAT_OPTIONS)).toBe('{ "a": { "b": 1 } }\n')
  })

  it('keeps blank lines, raw tokens and key order of a source', async () => {
    const src = '{\n  "b": 1.0,\n\n  "a": "caf\\u00e9"\n}\n'
    expect(await formatJson(valueOf(src), src, DEFAULT_FORMAT_OPTIONS)).toBe(src)
  })

  it('is one changed line for one scalar edit in a Prettier-clean source', async () => {
    const src = '{\n  "id": "x",\n  "list": [{ "k": 1 }, { "k": 2 }],\n  "name": "Before"\n}\n'
    const value = valueOf(src) as { [k: string]: JsonValue }
    expect(await formatJson({ ...value, name: 'After' }, src, DEFAULT_FORMAT_OPTIONS)).toBe(
      src.replace('Before', 'After'),
    )
  })
})

describe('formatJson over the corpus fixtures', () => {
  it.each(corpusFiles)('%s: a save without edits equals the file, or Prettier of it', async (name) => {
    const text = readFileSync(join(CORPUS, name), 'utf8')
    const clean = (await prettierJson(text)) === text
    const out = await formatJson(valueOf(text), text, DEFAULT_FORMAT_OPTIONS)
    if (name === INTEGER_KEY_FIXTURE) {
      // Integer-like keys come first when the engine orders keys, so the member order may change; the value may not.
      expect(valueOf(out)).toEqual(valueOf(text))
      return
    }
    expect(out).toBe(clean ? text : await prettierJson(text))
  })

  it.each(corpusFiles)('%s: editing the first string value equals the same edit by hand', async (name) => {
    // The engine orders integer-like keys first, so a file with such a key can't match a by-hand edit.
    if (name.includes('traderinput_jsonform')) return
    const text = readFileSync(join(CORPUS, name), 'utf8')
    const match = /"([^"\\\n]{3,})"(?=\s*[,\]}])/.exec(text)
    expect(match).not.toBeNull()
    if (!match) return
    expect(text.split(`"${match[1]}":`)).toHaveLength(1)
    const value = valueOf(text)
    const walk = (v: JsonValue): JsonValue => {
      if (typeof v === 'string') return v === match[1] ? 'Edited value' : v
      if (Array.isArray(v)) return v.map(walk)
      if (v !== null && typeof v === 'object') {
        const out: { [k: string]: JsonValue } = {}
        for (const k of Object.keys(v))
          Object.defineProperty(out, k, { value: walk(v[k]), enumerable: true, writable: true, configurable: true })
        return out
      }
      return v
    }
    const handEdited = text.split(match[0]).join('"Edited value"')
    expect(await formatJson(walk(value), text, DEFAULT_FORMAT_OPTIONS)).toBe(await prettierJson(handEdited))
  })
})

const CORPUS_ROOT = process.env.STUDIO_CORPUS ? resolve(process.env.STUDIO_CORPUS) : null
const INTEGER_KEY_FILE = 'tnsw/sltb/1-application/traderinput_jsonform.json'

describe.skipIf(CORPUS_ROOT === null)('formatJson over the full artifacts repository (STUDIO_CORPUS)', () => {
  it('a save without edits is byte-identical for Prettier-clean files and Prettier of the file otherwise', async () => {
    const root = CORPUS_ROOT as string
    const files = execFileSync('git', ['ls-files', '*.json'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\n')
      .filter(Boolean)
    const misses: string[] = []
    for (const file of files) {
      const text = readFileSync(join(root, file), 'utf8')
      const parsed = parseJson(text)
      if (!parsed.ok) continue
      const out = await formatJson(parsed.value, text, DEFAULT_FORMAT_OPTIONS)
      const expected = await prettierJson(text)
      const clean = expected === text
      if (out !== (clean ? text : expected) && file !== INTEGER_KEY_FILE) misses.push(file)
    }
    expect(misses).toEqual([])
  }, 600_000)
})
