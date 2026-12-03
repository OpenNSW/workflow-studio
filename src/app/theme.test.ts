// @vitest-environment node
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { STORAGE_KEY } from '@/app/theme'

describe('the inline theme script in index.html', () => {
  const html = readFileSync(resolve(import.meta.dirname, '../../index.html'), 'utf8')

  it('reads the key theme.ts stores the choice under', () => {
    expect(html).toContain(`localStorage.getItem('${STORAGE_KEY}')`)
  })

  it('follows the OS only for System, as resolveAppearance does', () => {
    expect(html).toContain("choice === 'dark'")
    expect(html).toContain("choice !== 'light'")
    expect(html).toContain('(prefers-color-scheme: dark)')
  })
})
