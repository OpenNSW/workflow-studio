// @vitest-environment node
// Opt-in: runs when STUDIO_CORE points at a checkout of OpenNSW/core (e.g. STUDIO_CORE=../core), and checks that every
// core function or type the rule table cites is in the file it cites.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RULES } from '@/domain/validation/rules'

const CORE = process.env.STUDIO_CORE ? resolve(process.env.STUDIO_CORE) : null

describe.skipIf(CORE === null)('the rule table cites code that exists in core (STUDIO_CORE)', () => {
  const cited = Object.entries(RULES).flatMap(([code, rule]) =>
    'source' in rule && rule.source.repo === 'core' ? [{ code, ...rule.source }] : [],
  )

  it('cites core for most rules', () => {
    expect(cited.length).toBeGreaterThan(40)
  })

  it.each(cited.map((c) => [c.code, c] as const))('%s: its file holds each cited symbol', (_code, source) => {
    const path = join(CORE as string, source.file)
    expect(existsSync(path), `${source.file} exists`).toBe(true)
    const text = readFileSync(path, 'utf8')
    for (const symbol of source.symbol.split(', ')) {
      expect(text.includes(symbol), `${source.file} has ${symbol}`).toBe(true)
    }
  })
})
