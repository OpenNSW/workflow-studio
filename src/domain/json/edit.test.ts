import { describe, expect, it } from 'vitest'
import { getAt, renameKey, setAt, setList, setSwitch, setText } from '@/domain/json/edit'
import type { JsonValue } from '@/domain/json/parse'
import { StudioError } from '@/domain/storage'

const loaded: JsonValue = { id: 'a', type: 'T', read: { roles: ['x'], other: 1 }, tail: true }

function code(f: () => unknown): string {
  try {
    f()
  } catch (e) {
    return e instanceof StudioError ? e.code : 'not a StudioError'
  }
  return 'no error'
}

describe('getAt', () => {
  it('reads nested members and items, and gives undefined for a missing or crossed step', () => {
    expect(getAt(loaded, ['read', 'roles', 0])).toBe('x')
    expect(getAt(loaded, [])).toBe(loaded)
    expect(getAt(loaded, ['nope'])).toBeUndefined()
    expect(getAt(loaded, ['id', 'deeper'])).toBeUndefined()
    expect(getAt(loaded, ['read', 'roles', 4])).toBeUndefined()
  })
})

describe('setAt', () => {
  it('replaces a member in place and copies only its path', () => {
    const next = setAt(loaded, ['read', 'other'], 2, loaded) as Record<string, JsonValue>
    expect(Object.keys(next)).toEqual(['id', 'type', 'read', 'tail'])
    expect(next.read).toEqual({ roles: ['x'], other: 2 })
    expect((next.read as Record<string, JsonValue>).roles).toBe(
      (loaded as Record<string, Record<string, JsonValue>>).read.roles,
    )
    expect(getAt(loaded, ['read', 'other'])).toBe(1)
  })

  it('appends a key that loaded does not have', () => {
    expect(Object.keys(setAt(loaded, ['extra'], 1, loaded) as object)).toEqual(['id', 'type', 'read', 'tail', 'extra'])
  })

  it('creates missing object containers', () => {
    expect(setAt({}, ['a', 'b'], 1, {})).toEqual({ a: { b: 1 } })
  })

  it('puts a cleared and retyped key back at its loaded position, even with another edit in the value', () => {
    const cleared = setAt(loaded, ['type'], undefined, loaded)
    expect(Object.keys(cleared as object)).toEqual(['id', 'read', 'tail'])
    const edited = setAt(cleared, ['tail'], false, loaded)
    const retyped = setAt(edited, ['type'], 'U', loaded)
    expect(Object.keys(retyped as object)).toEqual(['id', 'type', 'read', 'tail'])
    expect(retyped).toEqual({ ...(loaded as object), type: 'U', tail: false })
  })

  it('puts a loaded first key back first when no predecessor is present', () => {
    const cleared = setAt(loaded, ['id'], undefined, loaded)
    expect(Object.keys(setAt(cleared, ['id'], 'b', loaded) as object)[0]).toBe('id')
  })

  it('uses the nearest loaded predecessor that is still present', () => {
    const cleared = setAt(setAt(loaded, ['type'], undefined, loaded), ['read'], undefined, loaded)
    expect(Object.keys(setAt(cleared, ['read'], {}, loaded) as object)).toEqual(['id', 'read', 'tail'])
  })

  it('removes a container left empty when loaded has nothing there, and keeps one loaded has', () => {
    const added = setAt({ id: 'a' }, ['read', 'roles'], ['x'], { id: 'a' })
    expect(setAt(added, ['read', 'roles'], undefined, { id: 'a' })).toEqual({ id: 'a' })
    const cleared = setAt({ read: { roles: ['x'] } }, ['read', 'roles'], undefined, { read: { roles: ['x'] } })
    expect(cleared).toEqual({ read: {} })
  })

  it('edits, appends and removes list items', () => {
    expect(setAt(loaded, ['read', 'roles', 0], 'y', loaded)).toMatchObject({ read: { roles: ['y'] } })
    expect(setAt(loaded, ['read', 'roles', 1], 'z', loaded)).toMatchObject({ read: { roles: ['x', 'z'] } })
    expect(setAt(loaded, ['read', 'roles', 0], undefined, loaded)).toMatchObject({ read: { roles: [] } })
    expect(code(() => setAt(loaded, ['read', 'roles', 3], 'z', loaded))).toBe('invalid_value')
  })

  it('refuses a path that crosses a scalar or the wrong container kind', () => {
    expect(code(() => setAt(loaded, ['id', 'x'], 1, loaded))).toBe('invalid_value')
    expect(code(() => setAt(loaded, ['read', 0], 1, loaded))).toBe('invalid_value')
    expect(code(() => setAt(loaded, ['missing', 0], 1, loaded))).toBe('invalid_value')
  })

  it('treats an empty path as the root and refuses to delete it', () => {
    expect(setAt(loaded, [], 5, loaded)).toBe(5)
    expect(code(() => setAt(loaded, [], undefined, loaded))).toBe('invalid_value')
  })

  it('deleting an absent key changes nothing', () => {
    expect(setAt(loaded, ['nope'], undefined, loaded)).toEqual(loaded)
  })

  it('keeps a __proto__ key an ordinary key', () => {
    const next = setAt({}, ['__proto__'], 1, {}) as Record<string, JsonValue>
    expect(Object.keys(next)).toEqual(['__proto__'])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})

describe('renameKey', () => {
  it('renames in place', () => {
    expect(Object.keys(renameKey({ a: 1, b: 2, c: 3 }, 'b', 'z'))).toEqual(['a', 'z', 'c'])
  })

  it('refuses an empty, duplicate or missing key, and returns the object when nothing changes', () => {
    expect(code(() => renameKey({ a: 1 }, 'a', ''))).toBe('invalid_value')
    expect(code(() => renameKey({ a: 1, b: 2 }, 'a', 'b'))).toBe('invalid_value')
    expect(code(() => renameKey({ a: 1 }, 'x', 'y'))).toBe('invalid_value')
    const same = { a: 1 }
    expect(renameKey(same, 'a', 'a')).toBe(same)
  })
})

describe('setSwitch', () => {
  it('on writes true; off writes false when loaded has the member, and removes it otherwise', () => {
    const base: JsonValue = { claimable: true }
    expect(setSwitch(base, ['claimable'], false, base)).toEqual({ claimable: false })
    const absent: JsonValue = { id: 'a' }
    const on = setSwitch(absent, ['claimable'], true, absent)
    expect(on).toEqual({ id: 'a', claimable: true })
    expect(setSwitch(on, ['claimable'], false, absent)).toEqual(absent)
  })

  it('on then off then on gives a value equal to loaded', () => {
    const base: JsonValue = { claimable: true }
    const off = setSwitch(base, ['claimable'], false, base)
    expect(setSwitch(off, ['claimable'], true, base)).toEqual(base)
  })
})

describe('setText and setList', () => {
  it('remove the member for empty input, unless loaded holds the empty value there', () => {
    const withEmpty: JsonValue = { t: '', l: [], u: 'x' }
    expect(setText({ t: 'a' }, ['t'], '', { t: 'a' })).toEqual({})
    expect(setText({ t: 'a' }, ['t'], '', withEmpty)).toEqual({ t: '' })
    expect(setList({ l: ['a'] }, ['l'], [], { l: ['a'] })).toEqual({})
    expect(setList({ l: ['a'] }, ['l'], [], withEmpty)).toEqual({ l: [] })
  })

  it('write non-empty input as it is', () => {
    expect(setText({}, ['t'], 'v', {})).toEqual({ t: 'v' })
    expect(setList({}, ['l'], ['v'], {})).toEqual({ l: ['v'] })
  })
})
