// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { KIND_RULES, rulesFor } from '@/domain/artifacts/kinds'
import { ARTIFACT_FILE_EXTENSIONS } from '@/shared/paths'

describe('KIND_RULES', () => {
  it.each(Object.entries(KIND_RULES))('%s: every extension is an artifact file extension', (_kind, rules) => {
    expect(rules.extensions.length).toBeGreaterThan(0)
    for (const ext of rules.extensions) expect(ARTIFACT_FILE_EXTENSIONS as readonly string[]).toContain(ext)
  })

  it('does not require an id of a text kind', () => {
    for (const rules of Object.values(KIND_RULES)) if (rules.format === 'text') expect(rules.requiresId).toBe(false)
  })
})

describe('rulesFor', () => {
  it('finds a known kind and not an unknown or inherited one', () => {
    expect(rulesFor('workflow')).toBe(KIND_RULES.workflow)
    expect(rulesFor('future_kind')).toBeUndefined()
    expect(rulesFor('toString')).toBeUndefined()
  })
})
