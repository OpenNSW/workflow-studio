// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { KIND_RULES, type KindRules } from '@/domain/artifacts/kinds'
import { DESCRIPTOR_VERSION, SINCE, honoured, notHonouredReason } from '@/domain/plugins/since'
import { readPropertySchema } from '@/domain/plugins/schema'

describe('SINCE', () => {
  it('lists exactly the artifact kinds the format knows today, so a new kind fails here until it gets a minor', () => {
    const listed = Object.keys(SINCE)
      .filter((k) => k.startsWith('x-ref.kind.'))
      .map((k) => k.slice('x-ref.kind.'.length))
    expect(listed.sort()).toEqual(Object.keys(KIND_RULES).sort())
  })

  it('has no entry newer than the format the studio knows', () => {
    for (const [key, minor] of Object.entries(SINCE)) {
      expect(Number.isInteger(minor), key).toBe(true)
      expect(minor, key).toBeLessThanOrEqual(DESCRIPTOR_VERSION.minor)
    }
  })

  it('honours an item from its since minor on, and never an item the table lacks', () => {
    const table = { a: 2 }
    expect(honoured(table, 'a', { major: 1, minor: 1 })).toBe(false)
    expect(honoured(table, 'a', { major: 1, minor: 2 })).toBe(true)
    expect(honoured(table, 'b', { major: 1, minor: 9 })).toBe(false)
    expect(notHonouredReason(table, 'a')).toContain('1.2')
    expect(notHonouredReason(table, 'b')).toContain('not part of the format')
  })

  it('does not honour a kind added to KIND_RULES later in a @1.0 file', () => {
    const rules = KIND_RULES as Record<string, KindRules>
    rules.future_kind = {
      format: 'json',
      extensions: ['.json'],
      requiresId: false,
      rowIdWarning: false,
      creatable: false,
    }
    try {
      const { schema, warnings } = readPropertySchema(
        { type: 'object', properties: { a: { type: 'string', 'x-ref': { kind: 'future_kind' } } } },
        '/properties',
        'plugins/X.json',
        { major: 1, minor: 0 },
      )
      expect(schema.properties?.[0].schema.xRef).toBeUndefined()
      expect(warnings).toHaveLength(1)
      expect(warnings[0].message).toContain('not part of the format')
    } finally {
      delete rules.future_kind
    }
  })
})
