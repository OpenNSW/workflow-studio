import { describe, expect, it } from 'vitest'
import { RENDER_CONFIG_SHAPE, WORKFLOW_SHAPE, checkGoShape } from '@/domain/validation/goShape'

describe('checkGoShape', () => {
  it('accepts values of the declared types, null anywhere, and members it does not list', () => {
    expect(checkGoShape({ a: 'x', b: null, extra: 5 }, { object: { a: 'string', b: 'string' } }, '')).toEqual([])
    expect(checkGoShape(3, 'int', '/n')).toEqual([])
    expect(checkGoShape(true, 'bool', '/b')).toEqual([])
    expect(checkGoShape({ anything: [1] }, 'any', '/x')).toEqual([])
  })

  it('names the pointer and what Go expects for each wrong type', () => {
    expect(checkGoShape(1, 'string', '/a')).toEqual([{ pointer: '/a', expected: 'a string' }])
    expect(checkGoShape('1', 'bool', '/a')).toEqual([{ pointer: '/a', expected: 'true or false' }])
    expect(checkGoShape(1.5, 'int', '/a')).toEqual([{ pointer: '/a', expected: 'a whole number' }])
    expect(checkGoShape([], { object: {} }, '/a')).toEqual([{ pointer: '/a', expected: 'an object' }])
    expect(checkGoShape({}, { map: 'string' }, '')).toEqual([])
    expect(checkGoShape('x', { map: 'string' }, '/m')).toEqual([{ pointer: '/m', expected: 'an object' }])
    expect(checkGoShape({}, { array: 'string' }, '/l')).toEqual([{ pointer: '/l', expected: 'a list' }])
  })

  it('walks maps and arrays, escaping keys, and stops at the first wrong type of a branch', () => {
    expect(checkGoShape({ 'a/b': 1, c: 'ok' }, { map: 'string' }, '/m')).toEqual([
      { pointer: '/m/a~1b', expected: 'a string' },
    ])
    expect(checkGoShape(['a', 2, 'c', 4], { array: 'string' }, '/l').map((m) => m.pointer)).toEqual(['/l/1', '/l/3'])
    expect(checkGoShape({ a: { b: 1 } }, { object: { a: 'string' } }, '')).toEqual([
      { pointer: '/a', expected: 'a string' },
    ])
  })

  it('reads the workflow shape: a timer duration that is a number, a version with a fraction', () => {
    const wf = { id: 'w', version: 1.5, nodes: [{ id: 'a', timer: { duration: 5 } }], edges: [{ condition: 3 }] }
    expect(checkGoShape(wf, WORKFLOW_SHAPE, '').map((m) => m.pointer)).toEqual([
      '/version',
      '/nodes/0/timer/duration',
      '/edges/0/condition',
    ])
    expect(checkGoShape({ id: 'w', version: 2, nodes: [], edges: [] }, WORKFLOW_SHAPE, '')).toEqual([])
  })

  it('reads the render config shape', () => {
    const config = {
      sections: { a: { templateId: 3, handles: 'no', visibleWhen: { states: ['X', 1] } } },
      layouts: { l: 'x' },
    }
    expect(checkGoShape(config, RENDER_CONFIG_SHAPE, '').map((m) => m.pointer)).toEqual([
      '/sections/a/templateId',
      '/sections/a/visibleWhen/states/1',
      '/sections/a/handles',
      '/layouts/l',
    ])
  })
})
