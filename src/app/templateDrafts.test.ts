import { describe, expect, it } from 'vitest'
import { createTemplateDrafts } from '@/app/templateDrafts'

describe('createTemplateDrafts', () => {
  it('keeps one draft per path and forgets a dropped one', () => {
    const drafts = createTemplateDrafts()
    const state = { draft: { a: 1 }, jsonErrors: new Map() }
    drafts.set('p', state)
    expect(drafts.get('p')).toBe(state)
    expect(drafts.get('q')).toBeUndefined()
    drafts.drop('p')
    expect(drafts.get('p')).toBeUndefined()
  })
})
