// Acceptance tests for #14 beyond tests.md: design.md's `isListedWorkflow` cases ("Tests beside the code", paths.test.ts).
import { describe, expect, it } from 'vitest'
import { isListedWorkflow } from '@/shared/paths'

const manifest = (rows: unknown) => JSON.stringify({ artifacts: rows })

describe('isListedWorkflow', () => {
  it('D-P1: a workflow row whose path joins to the workflow path lists it', () => {
    const text = manifest([
      { id: 'other', kind: 'task_template', version: '', path: 'f/t.json' },
      { id: 'w', kind: 'workflow', version: '', path: 'f/w.json' },
    ])
    expect(isListedWorkflow(text, 'b/f/w.json')).toBe(true)
  })

  it('D-P2: a missing manifest (null) lists nothing', () => {
    expect(isListedWorkflow(null, 'b/f/w.json')).toBe(false)
  })

  it('D-P3: a manifest that does not parse lists nothing', () => {
    expect(isListedWorkflow('{ "artifacts": [', 'b/f/w.json')).toBe(false)
  })

  it('D-P4: the path listed with another kind is not a listed workflow', () => {
    expect(
      isListedWorkflow(manifest([{ id: 'w', kind: 'task_template', version: '', path: 'f/w.json' }]), 'b/f/w.json'),
    ).toBe(false)
  })

  it('D-P5: a manifest with no artifacts array lists nothing', () => {
    expect(isListedWorkflow('{}', 'b/f/w.json')).toBe(false)
    expect(isListedWorkflow('{ "artifacts": {} }', 'b/f/w.json')).toBe(false)
    expect(isListedWorkflow('[]', 'b/f/w.json')).toBe(false)
  })

  it('D-P6: a row path that joins to a different bundle path is not the workflow', () => {
    const text = manifest([{ id: 'w', kind: 'workflow', version: '', path: 'f/w.json' }])
    expect(isListedWorkflow(text, 'b/g/w.json')).toBe(false)
    expect(isListedWorkflow(text, 'b/w.json')).toBe(false)
    expect(isListedWorkflow(text, 'b/f/w.json/x.json')).toBe(false)
    expect(
      isListedWorkflow(manifest([{ id: 'w', kind: 'workflow', version: '', path: 'b/f/w.json' }]), 'b/f/w.json'),
    ).toBe(false)
  })

  it('D-P7: rows that are not objects or have a non-string path are skipped', () => {
    const text = manifest([
      null,
      3,
      { kind: 'workflow', path: 7 },
      { id: 'w', kind: 'workflow', version: '', path: 'f/w.json' },
    ])
    expect(isListedWorkflow(text, 'b/f/w.json')).toBe(true)
  })
})
