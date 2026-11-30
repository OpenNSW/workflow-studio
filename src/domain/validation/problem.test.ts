import { describe, expect, it } from 'vitest'
import { compareProblems, type Problem } from '@/domain/validation/problem'

const base: Problem = {
  severity: 'error',
  code: 'no_start',
  message: 'm',
  artifact: { bundle: 'b', kind: 'workflow', id: 'w', version: '' },
  path: 'b/w.json',
  pointer: '',
  source: { repo: 'core', file: 'f.go', symbol: 'F' },
}
const at = (pointer: string, over: Partial<Problem> = {}): Problem => ({ ...base, pointer, ...over })

describe('compareProblems', () => {
  it('puts errors before warnings, then orders by path', () => {
    const list = [at('/a', { severity: 'warning' }), at('/a', { path: 'b/z.json' }), at('/a', { path: 'b/a.json' })]
    expect(list.sort(compareProblems).map((p) => [p.severity, p.path])).toEqual([
      ['error', 'b/a.json'],
      ['error', 'b/z.json'],
      ['warning', 'b/w.json'],
    ])
  })

  it('orders pointers by document order: array indices numerically, a parent before its members', () => {
    const list = ['/nodes/10/id', '/nodes/2/id', '/nodes/2', '', '/edges/0/id'].map((p) => at(p))
    expect(list.sort(compareProblems).map((p) => p.pointer)).toEqual([
      '',
      '/edges/0/id',
      '/nodes/2',
      '/nodes/2/id',
      '/nodes/10/id',
    ])
  })
})
