import { parseTree, printParseErrorCode, type Node, type ParseError } from 'jsonc-parser'
import { StudioError } from '@/domain/storage'

export type JsonValue = null | boolean | number | string | JsonValue[] | { [k: string]: JsonValue }

export interface JsonParseError {
  code: 'invalid_json' | 'duplicate_key'
  message: string
  /** 1-based. */
  line: number
  /** 1-based. */
  column: number
}

/**
 * What the source text said about a value, kept so a save can write unchanged parts the way they were written.
 * Every hint carries the value it was read from.
 */
export type SourceHint =
  | { type: 'scalar'; raw: string; value: null | boolean | number | string }
  | {
      type: 'object'
      /** True when the source has a line break between `{` and the first key. */
      broken: boolean
      value: JsonValue
      members: ReadonlyMap<string, { keyRaw: string; hint: SourceHint; blankAfter: boolean }>
    }
  | { type: 'array'; value: JsonValue[]; items: readonly { hint: SourceHint; blankAfter: boolean }[] }

export type JsonParseResult = { ok: true; value: JsonValue; hints: SourceHint } | { ok: false; error: JsonParseError }

/** Adds an own, enumerable member, so a `__proto__` key is an ordinary key and the prototype is untouched. */
export function setMember<T>(target: { [k: string]: T }, key: string, value: T): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

function position(text: string, offset: number): { line: number; column: number } {
  const end = Math.min(Math.max(offset, 0), text.length)
  let line = 1
  let lineStart = 0
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10) {
      line++
      lineStart = i + 1
    }
  }
  return { line, column: end - lineStart + 1 }
}

function fail(text: string, offset: number, code: JsonParseError['code'], message: string): JsonParseResult {
  return { ok: false, error: { code, message, ...position(text, offset) } }
}

/** Prettier keeps a blank line after a member or item when, past the value, only `,` ends the line and the next line is empty. */
function blankLineAfter(text: string, end: number): boolean {
  let i = end
  while (i < text.length && (text[i] === ' ' || text[i] === '\t' || text[i] === ',')) i++
  if (text[i] === '\r') i++
  if (text[i] !== '\n') return false
  i++
  while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++
  return text[i] === '\n' || text[i] === '\r'
}

interface Built {
  value: JsonValue
  hint: SourceHint
}

class DuplicateKey extends Error {
  readonly offset: number
  constructor(key: string, offset: number) {
    super(`duplicate key ${JSON.stringify(key)}`)
    this.offset = offset
  }
}

function build(text: string, node: Node): Built {
  const end = node.offset + node.length
  switch (node.type) {
    case 'object': {
      const value: { [k: string]: JsonValue } = {}
      const members = new Map<string, { keyRaw: string; hint: SourceHint; blankAfter: boolean }>()
      const properties = node.children ?? []
      for (const property of properties) {
        const [keyNode, valueNode] = property.children ?? []
        const key = keyNode.value as string
        if (members.has(key)) throw new DuplicateKey(key, keyNode.offset)
        const built = build(text, valueNode)
        setMember(value, key, built.value)
        members.set(key, {
          keyRaw: text.slice(keyNode.offset, keyNode.offset + keyNode.length),
          hint: built.hint,
          blankAfter: blankLineAfter(text, valueNode.offset + valueNode.length),
        })
      }
      const first = properties[0]
      const broken = first !== undefined && text.slice(node.offset + 1, first.offset).includes('\n')
      return { value, hint: { type: 'object', broken, value, members } }
    }
    case 'array': {
      const items = (node.children ?? []).map((child) => {
        const built = build(text, child)
        return { built, blankAfter: blankLineAfter(text, child.offset + child.length) }
      })
      const value = items.map((i) => i.built.value)
      return {
        value,
        hint: { type: 'array', value, items: items.map((i) => ({ hint: i.built.hint, blankAfter: i.blankAfter })) },
      }
    }
    default: {
      const value = node.value as null | boolean | number | string
      return { value, hint: { type: 'scalar', raw: text.slice(node.offset, end), value } }
    }
  }
}

/** Strict JSON (no comments, no trailing commas, no duplicate keys, no byte-order mark), with the source hints. */
export function parseJson(text: string): JsonParseResult {
  if (text.startsWith('﻿')) return fail(text, 0, 'invalid_json', 'file starts with a byte-order mark')
  const errors: ParseError[] = []
  const tree = parseTree(text, errors, { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false })
  if (errors.length > 0) {
    const first = errors[0]
    return fail(text, first.offset, 'invalid_json', printParseErrorCode(first.error))
  }
  if (!tree) return fail(text, 0, 'invalid_json', 'ValueExpected')
  try {
    const built = build(text, tree)
    return { ok: true, value: built.value, hints: built.hint }
  } catch (e) {
    if (e instanceof DuplicateKey) return fail(text, e.offset, 'duplicate_key', e.message)
    throw e
  }
}

function describeKind(v: unknown): string {
  if (v === undefined) return 'undefined'
  if (typeof v === 'number') return String(v)
  return Object.prototype.toString.call(v).slice(8, -1)
}

function pointerOf(parts: string[]): string {
  return parts.length === 0
    ? '(the value itself)'
    : '/' + parts.map((p) => p.replace(/~/g, '~0').replace(/\//g, '~1')).join('/')
}

/** Converts a plain value to JsonValue, dropping `undefined` members; anything JSON can't hold is `invalid_value`. */
export function toJsonValue(value: unknown): JsonValue {
  const active = new Set<object>()
  const walk = (v: unknown, parts: string[]): JsonValue => {
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return v
    if (typeof v === 'number') {
      if (Number.isFinite(v)) return v
      throw new StudioError('invalid_value', `${pointerOf(parts)} isn't a JSON value (${describeKind(v)})`)
    }
    if (typeof v === 'object') {
      if (active.has(v)) throw new StudioError('invalid_value', `${pointerOf(parts)} isn't a JSON value (circular)`)
      active.add(v)
      try {
        if (Array.isArray(v)) return v.map((item, i) => walk(item, [...parts, String(i)]))
        const proto: unknown = Object.getPrototypeOf(v)
        if (proto !== Object.prototype && proto !== null) {
          throw new StudioError('invalid_value', `${pointerOf(parts)} isn't a JSON value (${describeKind(v)})`)
        }
        const out: { [k: string]: JsonValue } = {}
        for (const key of Object.keys(v)) {
          const member: unknown = (v as Record<string, unknown>)[key]
          if (member !== undefined) setMember(out, key, walk(member, [...parts, key]))
        }
        return out
      } finally {
        active.delete(v)
      }
    }
    throw new StudioError('invalid_value', `${pointerOf(parts)} isn't a JSON value (${describeKind(v)})`)
  }
  return walk(value, [])
}

/** Deep equality; object key order does not matter. */
export function jsonEqual(a: JsonValue, b: JsonValue): boolean {
  if (a === b) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((item, i) => jsonEqual(item, b[i]))
  }
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((k) => Object.hasOwn(b, k) && jsonEqual(a[k], b[k]))
}
