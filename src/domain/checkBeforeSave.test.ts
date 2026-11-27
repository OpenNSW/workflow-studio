import { describe, expect, it } from 'vitest'
import { idMismatchWarning } from '@/domain/checkBeforeSave'

describe('idMismatchWarning', () => {
  it('is null when the ids match', () => {
    expect(idMismatchWarning('workflow', 'a', { id: 'a' })).toBeNull()
  })

  it.each(['workflow', 'task_template', 'subtask_template', 'generic_template'])(
    'names both ids for a %s that differs',
    (kind) => {
      expect(idMismatchWarning(kind, 'row', { id: 'file' })).toEqual({
        code: 'id_mismatch',
        message: `the file's id "file" differs from its manifest row id "row"`,
        pointer: '/id',
      })
    },
  )

  it('accepts a generic template without an id, or with a non-string id', () => {
    expect(idMismatchWarning('generic_template', 'row', { sections: {} })).toBeNull()
    expect(idMismatchWarning('generic_template', 'row', { id: 5 })).toBeNull()
  })

  it('ignores other and unknown kinds and non-objects', () => {
    expect(idMismatchWarning('static_data', 'row', { id: 'x' })).toBeNull()
    expect(idMismatchWarning('future_kind', 'row', { id: 'x' })).toBeNull()
    expect(idMismatchWarning('workflow', 'row', [])).toBeNull()
    expect(idMismatchWarning('workflow', 'row', null)).toBeNull()
  })
})
